// ============================================================
// orOS Studio — App logic (v1.0.0)
// A small multitrack audio studio: tracks of audio clips on a
// timeline, recorded from a microphone or sound card or imported from
// files, played and looped against a click, and exported as WAV.
//   - up to 8 stereo tracks: volume, pan, mute, solo, colour, order
//   - clips: move (also to another track), trim both edges, split,
//     duplicate, delete, gain, fade in / out; snap to bar or beat
//   - transport: play / stop, back to start, loop region (drag on the
//     ruler), tempo and beats in a bar, click (metronome), master
//   - recording on the armed track, with a latency offset
//   - export of the whole song or the loop to WAV (16 or 24 bit), MP3
//     or Ogg Opus (encode.js)
//   - undo / redo, several projects
//   - effects: NULL JSFX chains on every track and the master (fx.js),
//     with sidechain keys from other tracks
//   - automation lanes per track: volume, pan and any effect slider
//   - MIDI keyboard (Web MIDI) and on-screen keys playing a built-in
//     synth (midi.js); recorded as audio on an audio track
//   - instrument (MIDI) tracks: MIDI clips of notes played by a built-in
//     instrument through the track's effects and automation, recorded
//     from the keyboard, edited in the piano roll (roll.js, notes.js),
//     imported and exported as .mid files; a loop library (loops.js)
//   - a project as one orOS file (.orosstudio, ../bundle.js +
//     package.js): saved with its audio, opened as a new project,
//     also from an unzipped folder and from the system's "Open with"
// Data:
//   - synced slice "studio" (oros-studio-data): projects, tracks,
//     audio sources and clips, one entity at a time (core.js); the
//     effect chains are part of their track or project
//   - effect files (Convolution's IR) on the orOS disk, /internal/Studio/fx/
//   - audio files on the orOS disk, /internal/Studio/audio/, which
//     Vault Drive carries to the other devices (never in localStorage)
//   - device-local (R10): oros-studio-prefs (open project, zoom, snap,
//     click, devices, recording offset, armed track, export format,
//     shown automation lanes, MIDI and synth choices, piano roll
//     grid, zoom, tool and velocity, loop browser filters)
// Sections:
//   1. Constants, i18n, helpers
//   2. Storage + prefs
//   3. The open project, edits, undo
//   4. Audio files: disk, decoding, peaks
//   5. Drawing: header, transport, tracks, clips, ruler, playhead
//   6. Pointer: clips, ruler, lanes
//   7. Engine: playback, loop, click, meter
//   8. Recording
//   9. Import, export (9b: the .orosstudio file)
//  10. Dialogs: projects, names, track, settings
//  11. Toasts
//  12. Keyboard (Contract B)
//  13. Sync slice + palette
//  14. Wiring & boot
// ============================================================
(function () {
  "use strict";

  var C           = window.StudioCore;
  var N           = window.StudioNotes;
  var STORAGE_KEY = "oros-studio-data";
  var PREFS_KEY   = "oros-studio-prefs";
  var SAVE_MS     = 400;
  var MAX_UNDO    = 100;
  var MAX_FILE    = 1024 * 1024 * 1024;  // one imported file (a two-hour talk as WAV fits)
  var MAX_REC_SEC = 30 * 60;             // one take
  var PEAKS_PER_S = 100;
  var ZOOMS       = [1, 2, 4, 6, 10, 16, 25, 40, 60, 100, 160, 250, 400];   // pixels per second (1: three hours on one screen)
  var LOOKAHEAD   = 1.0;                 // seconds of audio scheduled ahead
  var TICK_MS     = 50;

  // ---------- 1. Constants, i18n, helpers ----------
  function appLang() {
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
      "app.name": "Studio", "proj.untitled": "Untitled project", "proj.default": "Project {n}",
      "sub.tracks": "{n} tracks · {t}", "sub.tracks1": "1 track · {t}", "sub.none": "No tracks yet",
      "transport.label": "Transport", "ruler.label": "Timeline: click to move the playhead, drag to set the loop",
      "f.bpm": "Tempo (BPM)", "f.sig": "Beats in a bar", "f.master": "Master",
      "sig.n": "{n}/4", "snap.bar": "Bar", "snap.beat": "Beat", "snap.off": "Free", "snap.lbl": "Snap",
      // STUDIO-DAW D2 + D6
      "snap.8": "1/8", "snap.16": "1/16",
      "fade.lin": "Straight", "fade.exp": "Slow start", "fade.log": "Fast start", "fade.s": "S-curve",
      "ed.noRange": "Drag on the ruler first to mark a time selection", "ed.deletedN": "{n} clips deleted", "ed.cut": "Time selection cut",
      "ed.groupTwo": "Select two or more clips to group them (Ctrl+click)", "ed.grouped": "{n} clips grouped", "ed.ungrouped": "Clips ungrouped",
      "ed.normalized": "Normalized to 0 dB", "ed.noGlue": "Only MIDI clips, or pieces of one sound file in a row, can be glued",
      "ed.takeFx": "Clip effects", "ed.selN": "{n} clips selected", "ed.props": "Properties…", "ed.glue": "Glue", "ed.reverse": "Reverse", "ed.normalize": "Normalize",
      "ed.sec": "Editing", "ed.rk": "REAPER keys (R loop, Ctrl+R record, Ctrl+D duplicate)", "ed.xf": "Crossfade clips that overlap",
      "ac.btn": "Actions", "ac.title": "Actions and keys", "ac.hint": "Every command of Studio by name. Click one to run it; click its keys to give it other keys (press the new key, Delete for none, Escape to stop). Your keys stay on this device. Press ? on the song to open this list.", "ac.find": "Find an action", "ac.none": "No action has that name.", "ac.reset": "All keys as they came", "ac.resetDone": "Every key is back as it came.", "ac.press": "Press a key…", "ac.noKey": "no key", "ac.setKey": "Keys of {name}", "ac.defKey": "Key as it came", "ac.keySet": "{key} now runs {name}.", "ac.keyMoved": "{key} now runs {name} (it ran {was} before).", "ac.keyNone": "{name} has no key now.", "ac.space": "Space", "ac.g.tr": "Transport", "ac.g.ed": "Editing", "ac.g.cl": "Clip", "ac.g.tk": "Track", "ac.g.vw": "View", "ac.g.mc": "Macro", "ac.play": "Play or stop", "ac.start": "Go to the start", "ac.end": "Go to the end of the song", "ac.record": "Record", "ac.loop": "Loop on or off", "ac.metro": "Click on or off", "ac.marker": "Add a marker here", "ac.markNext": "Next marker or region", "ac.markPrev": "Previous marker or region", "ac.undo": "Undo", "ac.redo": "Redo", "ac.selAll": "Select every clip", "ac.copy": "Copy clips", "ac.cut": "Cut clips", "ac.paste": "Paste clips at the cursor", "ac.split": "Split at the cursor", "ac.splitRange": "Split at the time selection", "ac.dup": "Duplicate clips", "ac.del": "Delete", "ac.delAll": "Delete the time selection on every track", "ac.group": "Group clips", "ac.ungroup": "Ungroup clips", "ac.glue": "Glue clips", "ac.fadeIn": "Fade in to the cursor", "ac.fadeOut": "Fade out from the cursor", "ac.nudgeL": "Nudge clips left", "ac.nudgeR": "Nudge clips right", "ac.props": "Clip properties", "ac.menu": "Clip menu", "ac.cmute": "Mute clip", "ac.clock": "Lock clip", "ac.reverse": "Reverse", "ac.normalize": "Normalize", "ac.pitchUp": "Pitch up a semitone", "ac.pitchDown": "Pitch down a semitone", "ac.rateUp": "Playrate up a semitone", "ac.rateDown": "Playrate down a semitone", "ac.rateReset": "Playrate back to 1", "ac.roll": "Edit notes", "ac.desel": "Deselect", "ac.tSolo": "Solo the track", "ac.tMute": "Mute the track", "ac.tArm": "Arm the track for recording", "ac.tDup": "Duplicate the track", "ac.tNext": "Next track", "ac.tPrev": "Previous track", "ac.tNew": "New track", "ac.zoomIn": "Zoom in", "ac.zoomOut": "Zoom out", "ac.zoomSel": "Zoom to the selection", "ac.zoomFit": "Zoom to the whole song", "ac.snap": "Snap on or off", "ac.mixer": "Mixer", "ac.actions": "Actions and keys", "ac.rhythms": "Rhythms", "rh.btn": "Rhythms", "rh.fail": "Rhythms could not open. Check the connection and try again.", "ac.copied": "{n} clips copied.", "ac.pasted": "{n} clips pasted.", "ac.empty": "Copy clips first (Ctrl+C).", "ac.noTrack": "Add a track first.", "ac.noFit": "No track here fits these clips.", "ac.muted": "Clip muted.", "ac.unmuted": "Clip heard again.", "ac.locked": "Clip locked.", "ac.unlocked": "Clip unlocked.", "ac.isLocked": "A locked clip stays as it is (Shift+L unlocks it).", "ac.isMuted": "muted", "ac.isLockedS": "locked", "ac.pitchNow": "Pitch {n}", "ac.rateNow": "Playrate {n}", "ac.audioOnly": "Only for audio clips.", "ac.on": "on", "ac.off": "off", "ac.copyOf": "{name} copy", "ac.tDupDone": "{name} duplicated.",
      "fz.freeze": "Freeze", "fz.unfreeze": "Unfreeze", "fz.again": "Freeze again", "fz.busy": "Freezing {name}…", "fz.done": "Frozen: {name}. Its effects rest; Unfreeze brings them back.", "fz.undone": "{name} plays through its effects again.", "fz.fail": "The track could not be frozen. Nothing was changed.", "fz.changed": "The track changed while it was being frozen: freeze it again.", "fz.noDisk": "Freezing needs the orOS disk.", "fz.stale": "Changed since it was frozen: it plays through its effects. Freeze again?", "fz.badge": "Frozen", "fz.no.none": "Choose a track first.", "fz.no.folder": "A folder cannot be frozen: freeze the tracks inside it.", "fz.no.bridge": "This track plays a plugin through orOS Bridge: use the plugin's own Freeze.", "fz.no.nofx": "This track has no effects or instrument to freeze.", "fz.no.keyed": "This track's effects listen to another track (sidechain), so it cannot be frozen alone.", "fz.no.keys": "Another track's effects listen to this one (sidechain), so it cannot be frozen.", "fz.no.empty": "This track has nothing to play.", "ac.freeze": "Freeze or unfreeze the track", "ac.perf": "Performance meter", "ac.visualizer": "Visualizer", "vz.btn": "Visualizer", "pf.btn": "Performance", "pf.title": "Performance meter", "pf.hint": "How hard Studio's effects work while the song plays, like REAPER's Performance Meter. It measures only while this window is open. Freezing a heavy track (its ⋮ menu or the table) plays it from a file instead.", "pf.load": "Audio load (Studio's effects)", "pf.worst": "Worst block", "pf.drops": "Dropouts", "pf.lat": "Latency", "pf.mem": "Memory", "pf.audio": "audio data {n} MB", "pf.heap": "page {n} MB", "pf.reset": "Reset", "pf.track": "Track", "pf.share": "Load", "pf.est": "estimate", "pf.idle": "Play the song to measure.", "pf.ms": "{n} ms of {b} ms", "pf.noStats": "not measured by this browser", "lite.ask": "This device cannot keep up with the song's effects, so the sound breaks up (it sounds distorted and dirty). Light playback prepares the sound of the {n} heaviest tracks once, on this device, and plays them from it. The song does not change.", "lite.go": "Light playback", "lite.always": "Always on this device", "lite.no": "Not now", "lite.btn": "Light playback", "lite.off": "All live again", "lite.busy": "Light playback: preparing {i} of {n} ({name})…", "lite.done": "Light playback: {n} tracks play from their prepared sound on this device. A change to one of them makes it live again.", "lite.fail": "Light playback could not prepare the tracks: they play live.", "lite.mem": "Light playback stopped: this device has no more memory for prepared tracks.", "lite.none": "This device cannot keep up with the song's effects, and no track can be prepared ahead (folders, sidechains and Bridge plugins stay live). Mute some tracks, or play the song on a computer.", "lite.badge": "Light", "lite.liveAgain": "Every track plays live again.", "lite.ready": "Nothing to lighten: every track that can be prepared is ready.", "ac.lite": "Light playback", "pm.label": "Phone mode: prepare the effects before playing", "pm.hint": "Some phones break up the sound while any effect runs live. In phone mode Studio prepares the tracks with effects on this device before it plays the song; faders, pan, mute, solo and sends stay live. On by itself on a touch screen without a mouse.", "pm.next": "Phone mode changes the next time Studio opens.", "pm.busy": "Phone mode: preparing {i} of {n} ({name})…", "pm.fail": "Phone mode: {name} could not be prepared and plays without its effects.", "pm.dry": "Phone mode: {list} play without their effects here (a folder's effects, sidechains, the master's effects and Bridge plugins cannot be prepared).", "pm.mem": "Phone mode: this device has no more memory for prepared tracks, so {list} play without their effects. Mute some tracks and play again.", "rt.btn": "Save to REAPER", "ac.rppSave": "Save into the REAPER project", "rt.saving": "Saving {name}…", "rt.saved": "Saved into {name}: {n} changes.", "rt.saved1": "Saved into {name}: 1 change.", "rt.reopened": "{name} opened. It is linked to its REAPER file.", "rt.nothing": "Nothing to write: the REAPER project already has every change.", "rt.tunings": "{n} tuning file(s) written beside the .rpp (REAPER: orOS Studio script › Use this song's tunings).", "rt.changed": "{name} was changed in REAPER after Studio opened it, so nothing was written. Open it again from Files to get REAPER's version.", "rt.fail": "{name} could not be saved. Nothing was changed.", "rt.missing": "{name} is not on the orOS disk any more.", "rt.off": "Not in a REAPER song: REAPER could not play it, so the song would sound different there.", "sk.busy": "Making {name} a NULL Sample Keys set, so it sounds the same in REAPER…", "sk.done": "{name} plays through NULL Sample Keys: the same sound in REAPER.", "sk.fail": "{name} could not be made a NULL set. Nothing was changed.", "sk.noDisk": "Making a NULL set needs the orOS disk.", "rt.r.fxfile": "files an effect opens (an impulse response, a JSFX sample set)", "rt.keys": "{n} NULL sample set(s) written beside the .rpp (REAPER: orOS Studio script › Use this song's sample sets).", "rt.printing": "Printing {n} clip(s) for REAPER…", "rt.prints": "{n} clip(s) printed for REAPER (Media/orOS print): REAPER plays Studio's own sound; the take each came from stays one click away.", "rt.copied": "{n} file(s) copied into the song's Media folder.", "rt.kept": "Kept only in Studio: {list}.", "rt.linked": "Linked to the REAPER file: Save to REAPER (Ctrl+S) writes your changes into it.", "rt.relinked": "The file was changed in REAPER, so it opened again as a new song. The earlier song «{name}» stays as it was, no longer linked.", "rt.r.folder": "folders", "rt.r.order": "the track order", "rt.r.send": "sends", "rt.r.lane": "new automation lanes", "rt.r.newfx": "new effects", "rt.r.learnt": "what an effect learnt (a noise profile, a pattern)", "rt.r.fxorder": "the effect order", "rt.r.fx": "an effect setting", "rt.r.frozen": "frozen tracks", "rt.r.take": "takes", "rt.r.midi": "notes of looped or shared MIDI items", "rt.r.clip": "clip settings REAPER keeps elsewhere", "rt.r.media": "clips whose file is outside the project folder", "rt.r.tempo": "tempo changes", "rt.r.master": "the master volume", "rt.r.inst": "instruments", "rt.r.lyrics": "lyrics of looped or shared MIDI items, or of items with other text events (Export MIDI carries them)", "rt.title": "REAPER project", "rt.other": "Studio on another device", "rt.ro": "{who} has this project open, so Studio does not write into it.", "rt.roBtn": "Open in REAPER · Take over", "rt.take": "Take over", "rt.askTake": "{who} has this project open. If you take it over, Studio writes into it, and changes made there and not yet saved are lost when it saves. Take it over?", "rt.taken": "{who} took the project over: Studio no longer writes into it.", "rt.checking": "Checking whether REAPER has this project open… Try again in a moment.", "rt.free": "The project was closed elsewhere: Studio can write into it again.", "rt.conflict": "{name} was changed in REAPER after Studio opened it. Nothing was overwritten: your version is saved beside it as «{copy}». Open REAPER's version in Studio?", "rt.openReaper": "Open REAPER's version", "ac.rppInfo": "REAPER project size", "rt.size": "The REAPER project and its media: {n} in {k} files. The largest:", "rt.sizeMissing": "{n} files are not on the orOS disk.", "rt.space": "Free in your cloud: {free} of {total}.", "rt.noSpace": "Your cloud does not say how much space is free.", "rt.tooBig": "The project may not fit in your cloud's free space: free some space there, or collect fewer media.",
      "aj.stems": "Separating for Claude", "aj.midi": "Turning sound into MIDI for Claude", "aj.hint": "Claude asked for this through orOS Gate. The files go into Claude's folder; your open song does not change. Stop ends it.", "aj.stop": "Stop", "rc.sec": "Recording", "rc.cin": "Count-in before recording", "rc.cin0": "Off", "rc.cin1": "1 bar", "rc.cin2": "2 bars", "rc.punch": "Punch: record only inside the time selection", "rc.hint": "Count-in: the click counts the bars in, then the song plays and records from the playhead; what you play during the count-in is not kept. Punch: with a time selection on the ruler and the loop off, only what lies inside it is kept, and recording stops at its end. With the loop on, every round becomes a take (audio and MIDI).", "rc.punchAt": "Punch: records {a} – {b}", "rc.counting": "Counting in, then recording", "rc.punchOn": "Punch on", "rc.punchOff": "Punch off", "ac.cin": "Count-in: off, 1 or 2 bars", "ac.punch": "Punch on or off", "sm.handle": "Stretch marker: drag to move, double-click to remove", "sm.dropped": "Stretch markers and envelopes removed: they do not apply backwards", "sm.none": "Select an audio clip under the playhead", "sm.added": "Stretch marker added", "sm.cleared": "Stretch markers cleared", "sm.removed": "Stretch marker removed", "sm.quant": "Warp to grid", "sm.quantDone": "{n} stretch markers on the grid", "ac.smAdd": "Add a stretch marker at the playhead", "ac.smClear": "Clear the stretch markers", "en.handle": "drag to move, double-click to remove", "en.showV": "Volume envelopes shown: Shift+click a clip to add a point", "en.showP": "Pitch envelopes shown: Shift+click a clip to add a point", "en.hide": "Envelopes hidden", "en.removed": "Envelope point removed", "en.cleared": "Envelope cleared", "en.scrubOn": "Scrub on", "en.scrubOff": "Scrub off", "en.btn": "Envelope", "en.btnV": "Envelope: volume", "en.btnP": "Envelope: pitch", "en.scrub": "Scrub: a drag on the ruler plays the sound under it (Shift+drag sets the loop range; Alt+drag always scrubs)", "ac.envVol": "Show the volume envelopes of the clips", "ac.envPitch": "Show the pitch envelopes of the clips", "ac.envClear": "Clear the shown envelope", "ac.scrub": "Scrub on or off", "rq.title": "Render queue", "rq.hint": "Add an export or stems to the queue from their dialogs, with the range and format they have now; Render all renders every job one after another, song by song, while you do something else. Mixes go to Files › Studio › Renders, stems to Studio › Stems. The queue stays on this device.", "rq.none": "The queue is empty.", "rq.add": "Add to the render queue", "rq.added": "Added to the render queue ({n} jobs)", "rq.full": "The render queue holds {n} jobs.", "rq.open": "Render queue ({n})…", "rq.remove": "Remove", "rq.clear": "Clear the queue", "rq.stop": "Stop after this job", "rq.go": "Render all", "rq.all": "whole song", "rq.loop": "loop", "rq.region": "region {n}", "rq.stems": "{n} stems", "rq.failed": "failed (its sounds may be missing)", "rq.busy": "Job {i} of {n}: {name}", "rq.done": "{n} jobs rendered.", "rq.doneBad": "{n} jobs rendered, {m} failed and stay in the queue.", "rq.stopped": "Stopped after {n} jobs.", "ac.renderQueue": "Render queue", "trm.props": "Track properties…", "trm.custom": "Exact colour…", "trm.exact": "Exact colour", "trm.shades": "Shades of its colour for the tracks inside", "trm.del": "Delete the track", "trm.noKids": "No tracks inside this folder.", "trm.shaded": "{n} tracks in shades of the folder's colour", "vw.btn": "Views", "vw.title": "Views", "vw.hint": "A view keeps the zoom, where the song is scrolled to, the open panels (keyboard, loops, mixer, effects) and the shown envelope, like REAPER's screensets. Save up to five and open one with a click or an action key (Actions › View 1 to 5). Views stay on this device.", "vw.save": "Save here", "vw.open": "Open", "vw.slot": "View {n}", "vw.name": "Name of view {n}", "vw.saved": "View {n} saved", "vw.empty": "View {n} is empty: save one first.", "vw.opened": "{name} opened", "ac.views": "Views", "ac.view1": "Open view 1", "ac.view2": "Open view 2", "ac.view3": "Open view 3", "ac.view4": "Open view 4", "ac.view5": "Open view 5", "ac.viewSave1": "Save view 1", "ac.viewSave2": "Save view 2", "ac.viewSave3": "Save view 3", "ac.viewSave4": "Save view 4", "ac.viewSave5": "Save view 5", "ac.tMenu": "Track menu", "spx.btn": "Spectral edit…", "spx.title": "Spectral edit", "spx.hint": "The clip's sound as a picture: time across, pitch up (low at the bottom). Drag a rectangle around a sound (a cough, a squeak, a hum, a too loud note), choose a gain and Apply: only that part turns down or up, with soft edges. Like REAPER's spectral edits.", "spx.cv": "The clip's spectrum; drag to select, or use the arrow keys to set a frequency band over the whole clip", "spx.gain": "Gain for the selection", "spx.add": "Apply to the selection", "spx.busy": "Working…", "spx.how": "Drag a rectangle over the picture.", "spx.band": "Band {lo} to {hi} Hz", "spx.zero": "Choose a gain other than 0 dB.", "spx.full": "A clip holds {n} spectral edits.", "spx.small": "The selection is too small.", "spx.done": "Spectral edit applied", "spx.item": "{a}–{b}, {lo}–{hi} Hz, {g} dB", "spx.none": "No spectral edits on this clip.", "ac.spectral": "Spectral edit",
      "ed.rip": "Ripple editing", "ed.ripOff": "Off", "ed.ripTrack": "This track", "ed.ripAll": "All tracks",
      "ed.keys": "Keys: S split (Shift+S at the time selection), G group, U ungroup, F fade in to the cursor, Shift+F fade out from it, N snap on or off, arrows nudge, Ctrl+click adds a clip, Ctrl+drag copies, Alt+drag slips the sound inside a clip, Delete with no clip removes the time selection, Ctrl+M the mixer, ? every action and its keys (you can change them).",
      "it.rate": "Playrate", "it.pp": "Preserve pitch", "it.st": "Pitch (semitones)", "it.lp": "Loop the source", "it.rv": "Reverse", "it.fm": "Keep formants (voices)", "it.ft": "Follow the tempo",
      "tu.btn": "Tune…", "tu.title": "Tune: {name}", "tu.zin": "Zoom in", "tu.zout": "Zoom out", "tu.hear": "Hear while dragging", "tu.play": "Play", "tu.stop": "Stop", "tu.snap": "Snap to the key", "tu.reset": "Reset", "tu.drift": "Drift", "tu.vib": "Vibrato", "tu.apply": "Apply", "tu.grid": "The clip's notes: arrow keys pick and move them", "tu.how": "Drag a note up or down (it snaps to semitones; hold Alt for cents). Left and right arrows pick a note, up and down move it a semitone (Shift: 10 cents), S snaps it to the key, 0 puts it back. Drift pulls the note's wandering toward its pitch; Vibrato makes its wobble smaller or larger. Apply makes a new file: the original stays, and Tune opens it again later.", "tu.reading": "Listening to the notes…", "tu.none": "No notes were found in this clip. Tune works on one voice or one instrument playing one note at a time.", "tu.fail": "That did not work. Try again.", "tu.making": "Making the tuned sound…", "tu.done": "The clip plays the tuned sound. Undo puts the original back.", "tu.noSound": "The clip's sound is not here yet.", "tu.count": "{n} notes. Click one, or use the arrow keys.", "tu.selN": "{n} notes picked", "tu.sel1": "Note {i} of {n}: {from} → {to}", "tu.keyIs": "Key: {key}", "tu.noKey": "No key set (Snap goes to the nearest semitone)", "tu.suffix": "(tuned)", "tu.keyBtn": "Key", "tu.keyTitle": "Key", "tu.keyNote": "Key note", "tu.keyScale": "Scale", "tu.noKeyShort": "None", "tu.keyHint": "The song's key: Pitch Correction and the Harmonizer follow it, and Tune snaps to it.", "tu.detect": "Find the key", "tu.finding": "Listening to the song…", "tu.found": "The song is in {key}.", "tu.foundWeak": "Most likely {key}, but not clearly. Check it by ear.", "tu.noFound": "No key could be heard.", "tu.short": "The song is too short to find its key.", "tu.tuner": "Tuner", "tu.listen": "Listen to", "tu.input": "The input (microphone or sound card)", "tu.a4": "Reference A4 (Hz)", "tu.inputHint": "Play or sing one note.", "tu.trackHint": "The track is heard while the song plays.", "tu.pc": "Pitch correction", "tu.pcAudio": "Pitch correction is for voices and audio tracks.", "tu.pcNoKey": "Set the song's key (the Key button) and Pitch Correction follows it.",
      "sb.title": "Backups", "sb.hint": "While you work, Studio keeps a copy of the song every 5 minutes on the orOS disk (Studio/backups), the newest 20. The sound files stay where they are. Restore puts the song back as it was then; Undo takes it back.", "sb.open": "Backups of this song…", "sb.none": "No backups of this song yet.", "sb.now": "Back up now", "sb.restore": "Restore", "sb.restored": "The song is back as it was then.", "sb.saved": "Backed up.", "sb.bad": "That backup could not be read.",
      "tc.btn": "Changes", "tc.title": "Tempo changes and regions", "tc.sec": "Tempo changes", "tc.start": "Start", "tc.row": "Bar {n} · {t}", "tc.add": "Add a change at the playhead", "tc.rm": "Remove this tempo change", "tc.at": "{t}: {bpm} BPM, {sig}/4", "tc.hint": "A change starts at the bar the playhead is in. The ruler, the grid, Snap, the click and the bar count follow every change; MIDI and clips that follow the tempo keep the song's first tempo.", "tc.dup": "There is a change at this bar already. Move the playhead to another bar.", "tc.max": "At most {n}.",
      "bl.live": "Plays live through orOS Bridge: what you change in its window is heard about a third of a second later. Export renders it the same way.", "bl.hint": "Plays live through orOS Bridge on this computer while the song plays and on Export. Without the bridge it is skipped and the rest of the chain plays.", "bl.second": "Only the first plugin of this computer in a chain plays live; this one is skipped.", "bl.added": "{name} is in the track's effects and plays live through orOS Bridge.", "bl.frozen": "This is a frozen track: add the plugin to the track it was frozen from.", "bl.instAudio": "An instrument plugin plays the notes of an instrument track.", "bl.failed": "{name} stopped answering. The song goes on without it; press Play again to try once more.", "bl.pair": "Pair orOS Bridge first (a track's ⋮ › Plugin on this computer): {name} is skipped until then.", "bl.off": "orOS Bridge is not running on this computer: {name} is skipped.", "bl.offExport": "orOS Bridge is not running: the export skips the plugins of this computer.", "bl.failExport": "A plugin of this computer could not render ({name}): the export goes on without it.", "bl.preparing": "Preparing the plugins of this computer…", "br.live": "Add to the effects (live)", "fx.brCat": "orOS Bridge", "fx.brWin": "Window",
      "tl.show": "Take lanes ({n})", "tl.n": "Take {n}", "tl.useAll": "Use all of take {n}", "tl.del": "Delete take {n}", "tl.lane": "Take {n} of {name}: drag across it to use that stretch, click a clip to use all of it", "tl.clip": "Take {a} – {b}: Enter uses it", "tl.comped": "Take {n} plays from {a} to {b}", "tl.deleted": "Take deleted", "tl.rounds": "{n} takes on {name}: the last plays, the others wait in the take lanes", "tl.full": "A track holds {n} take lanes: the first rounds were left out",
      "sf.import": "Import SoundFont (.sf2)", "sf.title": "Import a SoundFont", "sf.preset": "Instrument", "sf.go": "Import", "sf.kit": "Kit", "sf.bank": "bank {n}", "sf.count": "{n} instruments", "sf.notSf2": "This is not a SoundFont (.sf2) file", "smk.btn": "Make an instrument", "smk.none": "Select one or more audio clips whose sound is here", "smk.one": "sampler", "smk.kit": "kit", "smk.busy": "Making the instrument…", "smk.doneOne": "{name} plays on a new track, across the keys from {note}", "smk.doneKit": "{name} plays on a new track: {n} sounds on the keys from C2 up",
      "rg.sec": "Regions", "rg.add": "Add the loop range as a region", "rg.none": "No regions yet. Drag a loop range on the ruler and add it here (without one, the four bars from the playhead).", "rg.name": "Region name", "rg.def": "Region {n}", "rg.loop": "Loop", "rg.export": "Export…", "rg.rm": "Remove this region", "rg.dup": "That region is there already.",
      "tx.btn": "Transients…", "tx.title": "Transients", "tx.sens": "Sensitivity", "tx.qSec": "Quantize the hits", "tx.grid": "Grid", "tx.strength": "Strength",
      "tx.dSec": "Hits to MIDI drums", "tx.note": "Drum", "tx.vel": "Velocity follows each hit", "tx.split": "Split at the hits", "tx.quant": "Split and quantize",
      "tx.midi": "Hits to MIDI drums", "tx.none": "Pick an audio clip whose sound has loaded.", "tx.found": "{n} hits in {c} clip(s). They show as lines on the clips.",
      "tx.noHits": "No hits found: try a higher sensitivity.", "tx.splitDone": "Split at {n} hits.", "tx.quantDone": "Split at {n} hits and moved them onto the grid.",
      "tx.midiDone": "{n} drum notes on «{name}».", "tx.midiTrack": "drums", "tx.loadFail": "Transients could not load. Check the connection and try again.",
      "tx.d.kick": "Kick", "tx.d.snare": "Snare", "tx.d.rim": "Rim", "tx.d.clap": "Clap", "tx.d.hat": "Closed hi-hat", "tx.d.ohat": "Open hi-hat",
      "tx.d.tom1": "Low tom", "tx.d.tom2": "Mid tom", "tx.d.tom3": "High tom", "tx.d.crash": "Crash", "tx.d.ride": "Ride",
      "rf.ab": "A/B ref", "rf.abHint": "Hear the reference in place of the mix, in time and at the same loudness", "rf.hint": "Kept with this song. While it plays, A/B on the transport bar switches between your mix and the reference, in time, at the song's loudness; it never goes into an export.", "rf.offset": "The reference's second at the song's start", "rf.saved": "The reference is kept with this song: A/B is on the transport bar.", "rf.loadFail": "The reference could not load.", "rf.mix": "Now your mix.", "rf.heard": "Now the reference «{name}», {n} dB to match your song.", "rf.noMatch": "Now the reference at its own level: play or measure the song so it can match its loudness.", "rf.tb": "Tonal balance against the reference", "rf.tbLine": "Your mix against the reference: lows {lo} dB, mids {mid} dB, highs {hi} dB.",
      "cp.btn": "Compose a part…", "cp.title": "Compose a part", "cp.hint": "A new instrument track with a part that follows the song: its key, the chords the other instrument tracks play and, for a bass, the kick drum. Change it like any other notes.", "cp.role": "Part", "cp.role.bass": "Bass", "cp.role.chords": "Chords", "cp.role.arp": "Arpeggio", "cp.role.melody": "Melody", "cp.role.drums": "Drums",
      "cp.style": "Style", "cp.st.groove": "With the kick", "cp.st.root": "Roots", "cp.st.walk": "Walking", "cp.st.pad": "Held", "cp.st.stabs": "Stabs", "cp.st.rhythm": "Rhythm", "cp.st.up": "Up", "cp.st.updown": "Up and down", "cp.st.down": "Down", "cp.st.steps": "Steps", "cp.st.leaps": "Leaps", "cp.st.rock": "Rock", "cp.st.four": "Four on the floor", "cp.st.half": "Half time",
      "cp.from": "From bar", "cp.to": "to bar", "cp.dens": "Density", "cp.reg": "Register", "cp.reg.auto": "Usual", "cp.reg.low": "Low", "cp.reg.mid": "Middle", "cp.reg.high": "High", "cp.go": "Compose", "cp.again": "Another version",
      "cp.done": "Composed on {name}, bars {a}-{b}.", "cp.song": "It follows the chords the other tracks play.", "cp.key": "No other track plays chords there: it follows the key, {key}.", "cp.c": "No key and no chords there: it is in C major (set the song's key with the Key button).", "cp.noBars": "Those bars are not in the song.", "cp.none": "There was nothing to write in those bars.", "cp.load": "The composer did not load. Try again.",
      "sc.btn": "Score…", "sc.title": "Score: {name}", "sc.scope": "Show", "sc.one": "This track", "sc.all": "All instrument tracks", "sc.chords": "Chord symbols", "sc.save": "Save as MusicXML", "sc.hint": "The notes are rounded to sixteenths and triplets for the score; the song does not change. Drum tracks are not shown yet. MusicXML opens in MuseScore, Finale, Sibelius and Dorico, and Import brings it back as notes.", "sc.load": "The score did not load. Try again.", "sc.none": "There are no notes to show.", "sc.busy": "Drawing the score…", "sc.sum": "{bars} bars, {n} notes", "mi.badScore": "{name} is not a MusicXML score Studio can read.",
      "mc.op.compose": "Compose a part", "th.btn": "Score check…", "th.title": "Score check: {name}", "th.again": "Check again", "th.none": "Nothing to question in this part.", "th.load": "The score check did not load. Try again.", "th.noMidi": "This track has no notes to check.", "th.hint": "Each line is a question for your ears, not a rule. Pick a line to go to its bar.", "th.count": "{n} things to look at.", "th.count1": "1 thing to look at.", "tu.dromos": "Dromos", "tu.noDromos": "None", "tu.findDromos": "Find the dromos", "tu.dromosFound": "The notes fit {d} on {k} ({pct} %).", "tu.noDromosFound": "There are no instrument notes to read the dromos from.", "tu.dromosHint": "With a dromos, the score check lists notes outside it as information.", "dr.major": "major", "dr.minor": "natural minor", "dr.niaventi": "niaventi (harmonic minor)", "dr.rast": "rast", "dr.usak": "usak / kiourdi", "dr.hijaz": "hijaz", "dr.hijazkiar": "hijazkiar", "dr.sabah": "sabah", "dr.pireotikos": "pireotikos", "dr.nikriz": "nikriz", "mc.op.review": "Score check", "ly.btn": "Lyrics…", "ly.title": "Lyrics: {name}", "ly.label": "Lyrics, a line for each sung line", "ly.hint": "One syllable for each note, in time order. Greek words split into syllables by themselves (καρ-διά and μια are sung as one syllable each); a hyphen splits where you want (δι-ά). For other languages put hyphens between syllables (beau-ti-ful). A _ holds the syllable over one more note. Check prosody shows stressed syllables that fall on weaker beats.", "ly.sum": "{s} syllables for {n} notes", "ly.check": "Check prosody", "ly.save": "Save", "ly.saved": "Lyrics saved", "ly.cleared": "Lyrics removed", "mc.a.lyrics": "lyrics (- clears)", "mc.a.feel": "feel (humanize)", "mc.v.tight": "tight", "mc.v.medium": "medium", "mc.v.loose": "loose", "mc.v.lofi": "lo-fi", "mc.v.laiko": "laïko", "mc.a.dromos": "dromos", "mc.a.tonic": "on (C, F#, Bb…)", "mc.a.all": "findings (on = all)", "mc.v.major": "major", "mc.v.minor": "natural minor", "mc.v.niaventi": "niaventi", "mc.v.rast": "rast", "mc.v.usak": "usak / kiourdi", "mc.v.hijaz": "hijaz", "mc.v.hijazkiar": "hijazkiar", "mc.v.sabah": "sabah", "mc.v.pireotikos": "pireotikos", "mc.v.nikriz": "nikriz", "mc.op.part": "Write a part", "mc.a.role": "part", "mc.a.style": "style", "mc.a.density": "density 1-5", "mc.a.register": "register", "mc.a.seed": "version", "mc.a.notes": "notes (pitch:beat:length)", "mc.v.bass": "bass", "mc.v.chords": "chords", "mc.v.arp": "arpeggio", "mc.v.melody": "melody", "mc.v.drums": "drums", "mc.v.low": "low", "mc.v.mid": "middle", "mc.v.high": "high",
      "sa.btn": "Make a native instrument…", "sa.what": "What to sample", "sa.what.cur": "The sound set in its window", "sa.what.all": "Every preset of the plugin", "sa.group": "Presets", "sa.allN": "All ({n})", "sa.noGroup": "Without a group", "sa.finding": "Asking the plugin for its presets…", "sa.none": "{name} shows no presets to other programs. Choose each sound in its window and sample it on its own.", "sa.oldBridge": "Every preset needs orOS Bridge 0.13.0 or newer. Update the bridge on this computer and try again.", "sa.estAll": "{p} presets, {n} notes each: at most {time}, about {size} on your disk. Each preset becomes its own instrument.", "sa.hours": "about {n} h", "sa.mins": "about {n} min", "sa.gb": "{n} GB", "sa.mb": "{n} MB", "sa.cont": "Continue ({k} of {n} done)", "sa.presetAt": "Preset {k} of {n}: {name}", "sa.noteAt": "(note {k} of {n})", "sa.allDone": "{n} instruments made from {name}; they are in your instruments.", "sa.left": "{n} presets made no sound or were refused and were left out.", "sa.paused": "Stopped: {k} of {n} presets are done. Continue picks up with the next one, also after closing Studio.", "sa.title": "Make a native instrument", "sa.hint": "orOS Bridge plays {name} note by note, with the sound you set in its window, and Studio keeps each note as a sample of a new instrument on your orOS disk. It then plays here with no bridge and no delay. The samples are yours, for your own use under the plugin's licence: orOS never shares them.", "sa.name": "Name", "sa.lo": "Lowest note", "sa.hi": "Highest note", "sa.step": "A note every", "sa.step1": "semitone", "sa.stepN": "{n} semitones", "sa.vel": "Velocity layers", "sa.hold": "Hold each note (s)", "sa.tail": "Release time (s)", "sa.est": "{n} notes, about {min} min, about {mb} MB on your disk.", "sa.stop": "Stop", "sa.go": "Sample", "sa.progress": "Sampling note {k} of {n}…", "sa.saving": "Saving the instrument…", "sa.done": "{name} is ready ({n} samples) and plays on this track; the plugin's slot is off. Undo puts the plugin back.", "sa.stopped": "Stopped. Nothing was saved.", "sa.silent": "The plugin made no sound. Choose a sound in its window (Effects › Window), then try again.", "sa.fail": "The sampling did not work. Try again.",
      "tp.saveTrack": "Save as track template…", "tp.saveProject": "Save as project template…", "tp.name": "Template name", "tp.fromTrack": "From a template",
      "tp.fromProject": "New from a template:", "demo.label": "Demo songs:", "demo.trap": "Trap", "demo.laiko": "Greek laïko", "demo.ambient": "Ambient", "demo.title": "Demo · {n}", "demo.credit": "Music made in orOS Studio with NULL JSFX. These songs are under CC BY-NC-SA 4.0 (credit, non-commercial, share alike), not MIT: change and share them freely, but not for money.", "demo.fail": "The demo song could not be loaded. Check the connection and try again.", "tp.saved": "Template «{n}» saved.", "tp.added": "Tracks from «{n}» added.", "tp.made": "New project from «{n}».",
      "tp.tooBig": "This is too big for a template.", "tp.max": "At most {n} templates and macros.", "tp.deleted": "«{n}» deleted.", "tp.tracks": "Track templates",
      "tp.projects": "Project templates", "tp.none": "None yet.", "tp.sec": "Templates",
      "tp.hint": "A template keeps tracks with their effects, sends, folders and instruments, without the music.", "mc.btn": "Macros", "mc.title": "Macros and templates",
      "mc.hint": "A macro is a row of commands that runs as one step: one Undo takes it all back.", "mc.new": "New macro", "mc.run": "Run", "mc.edit": "Edit", "mc.del": "Delete",
      "mc.rename": "Rename", "mc.none": "No macros yet.", "mc.done": "«{n}» ran: {k} changes.", "mc.nothing": "«{n}» changed nothing.", "mc.name": "Name", "mc.steps": "Steps",
      "mc.add": "Add the step", "mc.op": "Command", "mc.save": "Save", "mc.cancel": "Cancel", "mc.empty": "Add at least one step.",
      "mc.selHint": "@sel in Tracks or Clips: what is selected when the macro runs.", "mc.keep": "—", "mc.up": "Up", "mc.down": "Down", "mc.remove": "Remove",
      "mc.bad": "This step is not right: {e}", "mc.load": "The macro could not load.", "mc.defName": "Macro {n}", "mc.notes": "Note: {n}", "mc.op.clip": "Clips", "mc.op.split": "Split clips",
      "mc.op.notes": "MIDI notes", "mc.op.remove": "Delete clips", "mc.op.track": "Tracks", "mc.op.send": "Send", "mc.op.fx": "Effects", "mc.op.auto": "Automation",
      "mc.op.addtrack": "Add a track", "mc.op.deltrack": "Delete tracks", "mc.op.project": "Project", "mc.op.rename": "Rename the project", "mc.op.comp": "Comp a take",
      "mc.op.section": "Section (arranger)", "mc.a.ids": "clips (ids)", "mc.a.tracks": "tracks", "mc.a.what": "which", "mc.a.has": "name has", "mc.a.gain": "gain dB", "mc.a.fi": "fade in s",
      "mc.a.fo": "fade out s", "mc.a.time": "at second", "mc.a.bar": "at bar", "mc.a.secs": "length s", "mc.a.rate": "playrate", "mc.a.keeppitch": "keep pitch", "mc.a.semis": "semitones",
      "mc.a.loop": "loop", "mc.a.reverse": "reverse", "mc.a.pan": "pan", "mc.a.formants": "keep formants", "mc.a.follow": "follow tempo", "mc.a.fis": "fade-in shape",
      "mc.a.fos": "fade-out shape", "mc.a.vel": "velocity", "mc.a.vol": "volume dB", "mc.a.mute": "mute", "mc.a.lock": "lock", "mc.a.volenv": "volume envelope", "mc.a.pitchenv": "pitch envelope", "mc.a.spectral": "spectral edits", "mc.a.solo": "solo", "mc.a.c": "colour", "mc.a.title": "name",
      "mc.a.after": "below track", "mc.a.into": "into folder", "mc.a.folder": "folder", "mc.a.phase": "invert polarity", "mc.a.width": "width %", "mc.a.to": "to track",
      "mc.a.pre": "pre-fader", "mc.a.remove": "remove", "mc.a.master": "master", "mc.a.add": "add effect (id)", "mc.a.to_slot": "at slot", "mc.a.slot": "slot", "mc.a.on": "on",
      "mc.a.wet": "wet %", "mc.a.params": "sliders (1=-6, 2=0.5)", "mc.a.sidechain": "sidechain key", "mc.a.keyfollow": "key follow (slider:depth)", "mc.a.parallel": "parallel",
      "mc.a.lane": "lane (vol, pan, fx:1:2)", "mc.a.points": "points (s=value, …)", "mc.a.clear": "clear", "mc.a.inst": "instrument", "mc.a.template": "track template", "mc.a.bpm": "BPM",
      "mc.a.sig": "beats in a bar", "mc.a.bars": "loop bars (5-8)", "mc.a.key": "key (A minor)", "mc.a.take": "take", "mc.a.end": "to second", "mc.a.region": "region", "mc.a.act": "do",
      "mc.a.before": "before region (or end)", "mc.v.on": "on", "mc.v.off": "off", "mc.v.audio": "audio", "mc.v.midi": "MIDI", "mc.v.duplicate": "duplicate", "mc.v.delete": "delete",
      "mc.v.move": "move", "mc.v.copy": "copy", "mc.op.macro": "Another macro", "mc.a.name": "macro name", "mc.v.all": "all", "mc.nSteps": "{n} steps",
      "ar.dup": "Duplicate", "ar.del": "Delete with its music", "ar.moveTo": "Move to…", "ar.before": "Before «{n}»", "ar.end": "At the end",
      "ar.dupDone": "«{n}» was duplicated on every track.", "ar.delDone": "«{n}» was deleted and the song closed up.", "ar.moveDone": "«{n}» moved, with every track.",
      "ar.copyDone": "«{n}» was copied, with every track.", "ar.dragHint": "drag to move the section with every track, Ctrl+drag to copy it", "export.region": "The region «{n}»: {a} to {b}.",
      "st.btn": "Stems…", "st.title": "Stems", "st.hint": "Each picked track or folder as its own file, all the same length, so they line up from the same start. With effects each plays through its folders and the master, as in the mix; sends go to their own stems.", "st.fxLbl": "Effects", "st.fx": "With effects", "st.dry": "Without effects", "st.go": "Export the stems", "st.fmt": "WAV, {bits}-bit, {rate} kHz (as in Export).", "st.busy": "Stem {i} of {n}…", "st.done": "{n} stems saved in Files: {path}", "st.none": "Pick at least one track.", "st.long": "Stems are made for songs up to an hour long.",
      "mx.title": "Mixer", "mx.dock": "Under the tracks", "mx.full": "Full window", "mx.out": "Plays to", "mx.folder": "Folder", "mx.folderL": "Folder (other tracks can play into it)",
      "mx.noMove": "That effect cannot move there (MIDI effects, the instrument and audio effects keep their order)",
      "mx.send": "Send", "mx.pre": "Pre", "mx.post": "Post", "mx.preL": "Send before the fader", "mx.sendDel": "Remove the send", "mx.sendAdd": "Add a send",
      "mx.width": "Width", "mx.phase": "Flip the phase", "mx.clipReset": "Clipped: click to reset", "mx.on": "on", "mx.off": "off",
      "mx.noLoad": "The mixer could not load. Check the connection and try again.",
      // STUDIO-DAW D3 + D4
      "pk.title": "Pocket", "pk.mic": "Pocket mic", "pk.chords": "Pocket chords", "pk.bass": "Pocket bass", "pk.lead": "Pocket lead", "fxb.title": "Effects browser", "fxb.cats": "Kinds of effects", "fxb.all": "All", "fxb.fav": "Favourites", "fxb.rec": "Used last",
      "fxb.favL": "Favourite", "fxb.addSel": "Add to the selected track", "fxb.noTrack": "Select a track first", "fxb.noFav": "No favourites yet: tap ☆ next to an effect.",
      "fxb.hint": "Drag an effect onto a track, a clip, a mixer strip or the master. Double-click, Enter or + adds it to the selected track.",
      "fxb.added": "{fx} added to {to}", "fxb.noMidiClip": "MIDI clips have no clip effects; add it to the track", "fxb.midiOnly": "MIDI effects go on instrument tracks",
      "fx.mix": "Mix (wet)", "fx.ab": "Compare two settings: A and B", "fx.abA": "A ⇄ B", "fx.abB": "B ⇄ A", "fx.latency": "Delay {n} ms",
      "fx.allOff": "Bypass all", "fx.allOn": "All on", "fx.copy": "Copy chain", "fx.paste": "Paste chain", "fx.save": "Save chain…", "fx.load": "Load chain…",
      "fx.emptyChain": "This chain has no effects", "fx.copied": "{n} effects copied", "fx.pasted": "Chain {name} in place", "fx.chainFile": "orOS effect chain",
      "fx.badChain": "This is not an orOS effect chain", "fx.lane": "Automate: {name}",
      "au.mode": "Automation mode", "au.m.read": "Read", "au.m.touch": "Touch", "au.m.latch": "Latch", "au.m.write": "Write",
      "au.thin": "Fewer points", "au.thinned": "{a} points made {b}", "au.selN": "{n} points selected", "au.shape": "Line after the point",
      "au.sh0": "straight", "au.sh1": "square", "au.sh2": "slow start", "au.sh3": "slow end", "au.armed": "A lane for {name} is under its track",
      "btn.metro": "Click", "btn.home": "Back to start", "btn.play": "Play", "btn.pause": "Pause", "btn.stop": "Stop",
      "btn.rec": "Record", "btn.recStop": "Stop recording", "btn.loop": "Loop",
      "btn.zoomIn": "Zoom in", "btn.zoomOut": "Zoom out",
      "btn.projects": "Projects", "btn.undo": "Undo", "btn.redo": "Redo", "btn.import": "Import audio",
      "btn.exportOpen": "Export", "btn.more": "Studio settings", "btn.close": "Close",
      "btn.addTrack": "+ Track", "btn.split": "Split", "btn.dupClip": "Duplicate", "btn.delClip": "Delete",
      "btn.newProject": "New project", "btn.cancel": "Cancel", "btn.ok": "OK", "btn.rename": "Rename",
      "btn.up": "Move up", "btn.down": "Move down", "btn.delTrack": "Delete track", "btn.export": "Export",
      "btn.devices": "Show device names", "btn.open": "Open", "btn.delProject": "Delete project",
      "track.mute": "Mute", "track.solo": "Solo", "track.folder": "folder", "track.arm": "Arm for recording", "track.more": "Track settings",
      "track.default": "Track {n}", "track.vol": "Volume",
      "empty.hint": "Import audio or add a track to start.",
      "f.gain": "Gain", "f.fadeIn": "Fade in", "f.fadeOut": "Fade out", "f.name": "Name",
      "f.vol": "Volume", "f.pan": "Pan", "sec.color": "Colour",
      "pan.c": "Centre", "pan.l": "{n} L", "pan.r": "{n} R", "db": "{n} dB", "db.off": "Off", "sec": "{n} s", "ms": "{n} ms",
      "proj.title": "Projects", "proj.empty": "No projects yet.", "proj.desc": "{n} tracks · {t}",
      "name.project": "Name of the project", "name.track": "Name of the track",
      "export.title": "Export", "sec.bits": "Bit depth", "sec.rate": "Sample rate",
      "mk.btn": "Markers",
      "tr.btn": "Transcript", "tr.hint": "Studio turns the episode's speech into text on this device, with the same speech model as Montage; the sound never leaves the device. Check the text and correct it, then Save: the site and the feed carry the saved transcript (WebVTT), and podcast apps can show it.", "tr.text": "Text (one line per cue: [minutes:seconds] words)", "tr.make": "Make the transcript", "tr.remake": "Make it again", "tr.del": "Delete the transcript", "tr.save": "Save", "tr.has": "Transcript saved.", "tr.none": "No transcript yet.", "tr.reading": "Reading…", "tr.loaded": "{n} lines. Edit them and Save.", "tr.replaceAsk": "Make a new transcript? The text in the box is replaced (the saved one stays until you Save).", "tr.needAsk": "The speech model (about {mb} MB) is downloaded once and kept on this device; it then works offline. Download it now?", "tr.download": "Download", "tr.noAsr": "This browser cannot run the speech model.", "tr.decoding": "Reading the episode file…", "tr.dl": "Downloading the speech model… {p}%", "tr.run": "Listening… {p}%", "tr.empty": "No speech was found in the episode.", "tr.made": "{n} lines. Check and correct them, then Save.", "tr.stopped": "Stopped.", "tr.gone": "The episode file is not on this device. Make it again here first.", "tr.net": "The speech model could not be downloaded. Check the connection and try again.", "tr.fail": "The transcript could not be made.", "tr.badText": "Nothing to save: each line starts with a time, like [1:05.5].", "tr.saved": "Saved, {n} lines. The next site or publish carries it.", "tr.saveFail": "The orOS disk did not accept the change.", "tr.delAsk": "Delete the saved transcript? The site keeps the old one until you publish again.", "tr.deleted": "The transcript is deleted.", "tr.dropAsk": "Close without saving the changes to the transcript?", "tr.drop": "Close without saving",
      "mk.hint": "Markers name places on the timeline. In a podcast episode they become its chapters. Press M to add one at the playhead.",
      "mk.none": "No markers yet.", "mk.add": "Add at the playhead", "mk.default": "Chapter {n}", "mk.added": "Marker at {time}",
      "mk.max": "A project has up to {n} markers", "mk.go": "Go to {time}", "mk.name": "Marker name", "mk.here": "To the playhead", "mk.del": "Delete",
      "mk.delName": "Delete marker {name}", "pod.btn": "Publish as podcast",
      "host.line": "The show is on another host?", "host.btn": "File for another host", "host.hint": "For a show that stays where it is (Spotify for Creators, for example): upload the MP3 there by hand and paste the description. The MP3 is the episode file with its tags, cover and chapters. No feed and no site are made.", "host.mp3": "Save the MP3", "host.text": "Description to paste (show notes, chapters, credits)", "host.copy": "Copy the description", "host.txt": "Save as .txt", "host.chapters": "Chapters",
      "pod.intro.hint": "Make a show, turn this project into one of its episodes, and download a ready site (feed, episodes, chapters, cover) to put on GitHub Pages, Netlify, Cloudflare Pages or a server of your own. Podcast apps follow its feed address.",
      "pod.sec.show": "Show", "pod.f.show": "Show", "pod.newShow": "New show…", "pod.untitledShow": "Untitled show", "pod.f.title": "Title",
      "pod.f.author": "Made by", "pod.f.desc": "Description", "pod.f.lang": "Language", "pod.f.type": "Order", "pod.type.episodic": "Newest first",
      "pod.type.serial": "In order (series)", "pod.f.cat": "Category", "pod.catNone": "No category", "pod.f.explicit": "Explicit content",
      "pod.f.url": "Site address",
      "pod.urlHint": "Where you will upload the site, for example https://yourname.github.io/show/. It must start with https. The feed is this address plus feed.xml.",
      "pod.f.email": "Owner e-mail (optional, public)",
      "pod.emailHint": "Apple Podcasts and other directories use it to check the show is yours. It is written in the feed, so anyone can read it.",
      "pod.f.fund": "Support link (optional)", "pod.f.cover": "Cover", "pod.coverNone": "No cover yet.", "pod.coverPick": "Choose a picture",
      "pod.coverAtelier": "Design it in Atelier",
      "pod.coverHint": "A square picture of at least 1400 × 1400 pixels. Studio cuts it square, makes it at most 3000 × 3000 and removes the photo's hidden details (place, camera).",
      "pod.coverBusy": "Preparing the cover…", "pod.atelierHint": "Atelier opens a 3000 × 3000 design. Save it as a picture in Files, then choose it here.",
      "pod.save": "Save show", "pod.del": "Delete show", "pod.saved": "Saved",
      "pod.delAsk": "Delete the show “{name}”? Its {n} episodes stay as projects; they only leave the show.", "pod.sec.ep": "This project as an episode",
      "pod.epAdd": "Add to this show", "pod.epOther": "This project is an episode of “{name}”.", "pod.f.n": "Episode number", "pod.f.se": "Season",
      "pod.f.epType": "Kind", "pod.f.date": "Date", "pod.epType.full": "Episode", "pod.epType.trailer": "Trailer", "pod.epType.bonus": "Bonus",
      "pod.f.epTitle": "Episode title", "pod.f.epDesc": "Show notes", "pod.f.sound": "Sound", "pod.mono": "Mono", "pod.stereo": "Stereo",
      "pod.sizeHint": "About {s} an hour.", "pod.chapters": "{n} chapters from the markers",
      "pod.noChapters": "No chapters: add markers on the timeline to make them.", "pod.intro": "Intro", "pod.chapter": "Chapter",
      "pod.fileNone": "No episode file yet.", "pod.fileReady": "Episode file ready: {d}, {s}.",
      "pod.stale": "The markers changed since: make the file again so its chapters match.", "pod.make": "Make the episode file",
      "pod.remake": "Make the file again", "pod.fileMade": "The episode file is ready", "pod.epSave": "Save", "pod.epLeave": "Take out of the show",
      "pod.leaveAsk": "Take this project out of the show? Its episode file stays on the disk until you delete the project.", "pod.untitledEp": "Episode",
      "pod.sec.eps": "Episodes", "pod.epsNone": "No episodes yet. Open a project and add it to this show.", "pod.draft": "draft",
      "pod.staleShort": "make again", "pod.sec.site": "The site",
      "pod.siteHint": "The ZIP holds everything the show needs. Upload what is inside it to the site address, keeping the folders. After each new episode, download it again and upload it over the old one.",
      "pod.feedIs": "Feed address:", "pod.noFeed": "set the site address first", "pod.copy": "Copy the feed address", "pod.copied": "Feed address copied",
      "pod.subscribe": "Follow in Podcasts", "pod.zip": "Download the site (ZIP)", "pod.zipBusy": "Making the ZIP…",
      "pod.zipDone": "Done. Upload its contents to {url}", "pod.staleAsk": "{n} episodes have chapters older than their markers. Make the site anyway?",
      "pod.miss.title": "Give the show a title", "pod.miss.author": "Say who makes it", "pod.miss.desc": "Write a description",
      "pod.miss.url": "Set the site address", "pod.miss.cover": "Choose a cover", "pod.miss.eps": "Make at least one episode file",
      "pod.err.title": "The show needs a title.", "pod.err.url": "The site address must be a full https address.",
      "pod.err.email": "That e-mail address does not look right.", "pod.err.fund": "The support link must be an http or https address.",
      "pod.err.noDisk": "The orOS disk is not available here.", "pod.err.cover": "That picture could not be read.",
      "pod.err.coverSmall": "The picture is smaller than 1400 × 1400 pixels.", "pod.err.long": "An episode can be at most three hours long.",
      "pod.err.missing": "These files are not on this device: {list}. Make the episode files again here, or wait until the disk syncs.",
      "pod.err.big": "The site is larger than 4 GB, which a ZIP cannot hold.",
      "pod.gh.h": "Publish on GitHub Pages", "pod.gh.hint": "Studio puts the site straight into a GitHub repository of yours and GitHub Pages serves it, free. Use a repository just for the show. The token needs access to that repository only, with Contents and Pages set to Read and write.", "pod.gh.newToken": "Make a token on GitHub", "pod.gh.repo": "Repository (owner/name)", "pod.gh.token": "Token", "pod.gh.tokenSet": "A token is saved on this device only. It is never synced.", "pod.gh.forget": "Forget the token", "pod.gh.go": "Publish", "pod.gh.forgot": "The token is gone from this device.", "pod.gh.other": "Your site address is {url}, but GitHub Pages serves this repository at {pages}. The feed only works at the address it was made for.", "pod.gh.step.repo": "Opening the repository…", "pod.gh.step.feed": "Reading the published feed…", "pod.gh.step.file": "Sending file {i} of {n}…", "pod.gh.step.commit": "Saving the new version…", "pod.gh.step.pages": "Checking GitHub Pages…", "pod.gh.done": "Published. In a minute or two it is online at {url}", "pod.gh.same": "Nothing had changed. The site is at {url}", "pod.gh.pagesOff": "Turn on GitHub Pages in the settings of {repo} (Pages, branch main, folder / root).", "pod.gh.err.repo": "That repository was not found. Write it as owner/name, and check that the token may use it.", "pod.gh.err.token": "Paste a GitHub token (it starts with github_pat_).", "pod.gh.err.store": "This browser cannot keep the token (private window?). Nothing was sent.", "pod.gh.err.auth": "GitHub did not accept the token. It may have expired; make a new one.", "pod.gh.err.perm": "The token may not write to this repository. Give it Contents: Read and write for it.", "pod.gh.err.rate": "GitHub asks to wait a while before more requests. Try again later.", "pod.gh.err.net": "GitHub could not be reached. Check the connection and try again.", "pod.gh.err.big": "A file is larger than 75 MB, which GitHub does not take. Make the episode shorter or at a lower bitrate.", "pod.gh.err.http": "GitHub answered with an error. Nothing was lost; try again.", "pod.gh.err.moved": "The repository changed while publishing. Nothing was lost; try again.", "pod.gh.err.name": "A file name cannot be used on GitHub.", "pod.dav.h": "Publish on Nextcloud or WebDAV", "pod.dav.hint": "Studio puts the site into a folder on your own server (Nextcloud, ownCloud or any WebDAV server) with your account. In Nextcloud make a folder just for the show, share it with a public link (no password, downloads allowed) and make an app password in Settings › Security. Podcast apps read the site through the public link (Nextcloud 29 or newer).", "pod.dav.url": "The show's folder (WebDAV address)", "pod.dav.share": "Public link of that folder", "pod.dav.user": "User name", "pod.dav.pass": "App password", "pod.dav.passSet": "A password is saved on this device only. It is never synced.", "pod.dav.forget": "Forget the password", "pod.dav.go": "Publish", "pod.dav.forgot": "The password is gone from this device.", "pod.dav.other": "Your site address is {url}, but the public link serves this folder at {pub}. The feed only works at the address it was made for.", "pod.dav.step.folder": "Opening the folder…", "pod.dav.step.feed": "Reading the published feed…", "pod.dav.done": "Published. It is online at {url}", "pod.dav.err.url": "Write the folder's WebDAV address, starting with https:// (in Nextcloud: Files › Settings › WebDAV, then the folder's path).", "pod.dav.err.share": "Paste the folder's public link, like https://cloud.example.com/s/AbCdEf123.", "pod.dav.err.user": "Write your user name on that server.", "pod.dav.err.pass": "Paste an app password for that account.", "pod.dav.err.store": "This browser cannot keep the password (private window?). Nothing was sent.", "pod.dav.err.auth": "The server did not accept the user name or app password.", "pod.dav.err.perm": "This account may not write to that folder.", "pod.dav.err.folder": "That folder was not found. Check the WebDAV address.", "pod.dav.err.moved": "The feed changed on the server while publishing (another device?). Nothing was lost; try again.", "pod.dav.err.big": "A file is too large for the server or the relay (at most 95 MB through the relay). Make the episode shorter or at a lower bitrate.", "pod.dav.err.full": "The server has no space left for these files.", "pod.dav.err.http": "The server answered with an error. Nothing was lost; try again.", "pod.dav.err.net": "The server could not be reached through the relay. Check the connection and try again later.", "pod.dav.err.cors": "The server could not be reached from the browser, and the orOS relay was not allowed for it. Check the connection, or publish again and allow it.", "pod.dav.err.target": "The relay only reaches servers at an https address on the usual ports.", "pod.dav.err.notdav": "That address is not a WebDAV folder.", "pod.dav.err.name": "A file name cannot be used on the server.", "pod.page.feed": "RSS feed", "pod.page.support": "Support",
      "pod.page.episode": "Episode", "pod.page.season": "Season", "pod.page.credit": "Made with orOS Studio", "pod.cat.Arts": "Arts",
      "pod.cat.Business": "Business", "pod.cat.Comedy": "Comedy", "pod.cat.Education": "Education", "pod.cat.Fiction": "Fiction",
      "pod.cat.Government": "Government", "pod.cat.History": "History", "pod.cat.Health & Fitness": "Health & Fitness",
      "pod.cat.Kids & Family": "Kids & Family", "pod.cat.Leisure": "Leisure", "pod.cat.Music": "Music", "pod.cat.News": "News",
      "pod.cat.Religion & Spirituality": "Religion & Spirituality", "pod.cat.Science": "Science", "pod.cat.Society & Culture": "Society & Culture",
      "pod.cat.Sports": "Sports", "pod.cat.Technology": "Technology", "pod.cat.True Crime": "True Crime", "pod.cat.TV & Film": "TV & Film",
      "bits.16": "16 bit", "bits.24": "24 bit", "rate.44100": "44.1 kHz", "rate.48000": "48 kHz",
      "export.loop": "The loop: {a} to {b}.", "export.all": "The whole song: {a} to {b}.",
      "export.busy": "Mixing…", "export.empty": "There is nothing to export yet.",
      "more.title": "Studio settings", "sec.audio": "Sound card", "f.input": "Input (recording)", "f.output": "Output",
      "dev.default": "System default", "dev.n": "Device {n}",
      "out.hint": "This browser always plays through the system output.",
      "sec.latency": "Recording offset", "f.latency": "Move new takes earlier by", "ll.on": "Low latency (orOS USB)", "ll.buf": "Buffer", "ll.ms": "{n} samples · {ms} ms", "ll.hint": "The same switch as System › Sound › Low latency: a small sound buffer for every program and the processor at full speed. Uses more battery.", "ll.now": "This browser delays the sound by about {n} ms on its way out.", "ll.restart": "The rest (the kernel's low latency) works from the next start.", "ll.err": "The switch could not be changed. Try System › Sound.",
      "lat.hint": "If takes land late against the click, raise this until they line up. The output delay the browser reports is already taken off.",
      "io.mode": "Record and play through", "io.browser": "This browser", "io.bridge": "orOS Bridge (your sound card)", "io.hint": "orOS Bridge opens your sound card itself (Windows Audio, ASIO®, JACK, PipeWire or ALSA): each take records the inputs you pick, in step with what you hear. Listen through your card's own monitoring, or through a plugin (below). The recording offset below is added on top.", "io.be": "Sound system", "io.in": "Record from the card", "io.ch": "Inputs", "io.out": "Listen through the card", "io.ex": "Sharing", "io.shared": "Shared with other programs", "io.excl": "Exclusive (lowest delay, other programs go quiet)", "io.test": "Check the inputs", "io.refresh": "Look again", "io.noBridge": "orOS Bridge is not running. Start it on this computer, then press Connect.", "io.looking": "Looking for sound cards…", "io.old": "This orOS Bridge cannot open sound cards yet. Get version 0.3.0 or newer.", "io.notRunning": "{name} (not running)", "io.nIn": "{n} channels", "io.one": "Input {n}", "io.pair": "Inputs {a} + {b} (stereo)", "io.all": "Every input, each on its own track ({n})", "io.ready": "Ready: Record now goes through {name}.", "io.none": "No sound card found. Is it plugged in? Press Look again.", "io.testing": "The card is open at {sr} Hz, about {ms} ms there and back. Play or sing to see the meters.", "io.openFail": "The sound card could not be opened. {why}", "io.prep": "Preparing the song for the sound card…", "io.pairFirst": "Pair orOS Bridge first: Settings › Record and play through.", "io.lost": "The computer could not keep up: {n} s of the take are missing.", "io.fx": "Listen through a plugin", "io.fxNone": "No plugin (the card's own monitoring)", "io.fxHint": "You hear the inputs through this plugin while you play and record, on outputs 1 and 2 of the card. Use headphones: a microphone near speakers howls. Turn your card's own direct monitoring off, or you hear yourself twice.", "io.fxGain": "Plugin level", "io.fxRec": "A take records", "io.fxDry": "The inputs as they come (the plugin stays on the track)", "io.fxWet": "The plugin's sound", "io.fxTesting": "The card is open at {sr} Hz. You hear the inputs through {name}, about {ms} ms from input to ears. Play or sing and set the sound in its window.", "io.fxOld": "This orOS Bridge cannot run a plugin on an input yet. Get version 0.5.0 or newer.", "io.fxFail": "{name} could not run on the input. The take goes on without it.", "io.fxSlow": "{name} could not keep up with the sound card and was switched off. Try a larger buffer in the card's settings.", "io.fxFailed": "{name} stopped working and was switched off.", "io.fxWinFirst": "Press Check the inputs first: the plugin opens with the card.", "io.midi": "MIDI keyboard", "io.noKeys": "No MIDI keyboard found", "io.fxInstHint": "Play your MIDI keyboard: orOS Bridge reads it itself and the instrument sounds on outputs 1 and 2 of the card. Record on an instrument track: the take keeps the notes you played, and the track keeps the instrument, ready to freeze.", "io.fxInstTesting": "The card is open at {sr} Hz. Play your keyboard: {name} answers in about {ms} ms. Set its sound in its window.", "io.fxNoKeys": "Choose the MIDI keyboard that plays {name}: Settings › Listen through a plugin.",
      "sec.metro": "Click", "f.metroVol": "Click volume",
      "disk.vault": "Audio files are kept on the orOS disk (Studio/audio) and Vault Drive carries them to your other devices.",
      "disk.local": "Audio files are kept on the orOS disk (Studio/audio), on this device. Turn on sync and Vault Drive to have them on your other devices too.",
      "clip.missing": "Audio not on this device yet", "clip.loading": "Loading…", "clip.bad": "Cannot read this audio",
      "busy.import": "Reading {name}…", "busy.saveTake": "Saving the take…",
      "toast.saveFail": "Could not save: storage is full",
      "rpp.opened": "{name} opened from REAPER: {t} tracks, {c} clips.", "rpp.diff": "Differences: {list}.",
      "rpp.bad": "{name} is not a REAPER project Studio can read",
      "rpp.r.sig": "a time signature Studio does not have (4/4 used)", "rpp.r.plugin": "an effect that is not a NULL JSFX effect Studio has",
      "rpp.r.fxmax": "effects past the limit of a chain", "rpp.r.state": "an effect whose settings could not be read (defaults used)",
      "rpp.r.param": "an effect setting Studio does not know", "rpp.r.env": "automation of a setting Studio does not know",
      "rpp.r.abspath": "a media file outside the project folder", "rpp.r.nobase": "media not found: open the project from its orOS Drive folder in Files",
      "rpp.r.outside": "a media file outside orOS Drive", "rpp.r.muted": "a muted item (left out)", "rpp.r.takes": "an item with MIDI takes or more than 16 (the active one used)",
      "rpp.r.nosource": "an item without a source", "rpp.r.section": "a section of a source (the whole file used)", "rpp.r.srckind": "a source kind Studio cannot play",
      "rpp.r.notes": "a MIDI item with more notes than a clip holds", "rpp.r.chanmode": "an item playing one channel (both used)",
      "rpp.r.mainsend": "a track that does not play to its folder or the master (it does in Studio)", "rpp.r.trackenv": "a track volume, pan or mute envelope (left out)", "rpp.r.takeenv": "a take pan or mute envelope, or a fader-scaled take volume envelope (left out)",
      "rpp.r.prefx": "a pre-effects send (sent after the effects)", "rpp.r.tracks": "more tracks than Studio holds", "rpp.r.clips": "more items than Studio holds",
      "rpp.r.masterenv": "automation on the master's effects", "rpp.r.print": "a Studio print take whose clip changed in REAPER (the take it was printed from is used)", "rpp.r.tempomap": "tempo changes (MIDI follows the first tempo)",
      "toast.dataBig": "Studio's projects are too big for this device's storage (3 MB). Remove clips or old projects first.", "toast.noAudio": "This browser cannot play sound",
      "toast.noDisk": "The orOS disk is not available, so audio cannot be kept",
      "toast.writeFail": "The audio could not be written to the orOS disk",
      "toast.tooBig": "{name} is larger than 1 GB", "toast.badFile": "{name} is not audio this browser can read",
      "toast.imported": "Imported: {name}", "toast.maxTracks": "A project has up to {n} tracks",
      "toast.maxClips": "A project has up to {n} clips",
      "toast.noClip": "Select a clip first", "toast.noSplit": "Put the playhead inside the clip to split it",
      "toast.clipDeleted": "Clip deleted", "toast.trackDeleted": "Track deleted", "toast.projDeleted": "Project deleted",
      "lic.btn": "Sound info", "lic.title": "Where this sound comes from", "lic.hint": "Write down who made the sound and under which licence, so the song can name them. It stays with the sound on every device.",
      "lic.f.title": "Title", "lic.f.by": "Made by", "lic.f.k": "Licence", "lic.f.url": "Link (page of the sound or its licence)", "lic.none": "Not set",
      "lic.cc0": "CC0 (no rights reserved)", "lic.by": "CC BY (name the author)", "lic.by-sa": "CC BY-SA (name the author, share alike)",
      "lic.pd": "Public domain", "lic.own": "My own sound", "lic.other": "Other (follow its own terms)",
      "stm.btn": "Separate…",
      "stm.title": "Separate vocals and instruments",
      "stm.of": "{name} ({t})",
      "stm.parts4": "4 parts: vocals, drums, bass, the rest",
      "stm.parts2": "2 parts: vocals and instrumental",
      "stm.how": "Each part comes as a new track at the same place, from the whole sound of this clip. The clip's own track is muted, not deleted. Everything happens on this device with Demucs (Meta, MIT); nothing is uploaded.",
      "stm.rights": "Parts of someone else's song are for your own use (practice, karaoke, study) unless its licence allows more.",
      "stm.download": "The first time, about {mb} MB are downloaded once and kept on this device.",
      "stm.time": "On this device it takes about {n} min.",
      "stm.resume": "A separation of this sound stopped at {n}%: it goes on from there.",
      "stm.long": "A sound longer than {n} minutes cannot be separated. Split it first.",
      "stm.tracks": "This needs {n} free tracks (a project has up to {max}). Delete a track or choose 2 parts.",
      "stm.phone": "On a phone it is slow and warm: keep it plugged in and the screen on.",
      "stm.go": "Separate",
      "stm.forget": "Remove the model",
      "stm.forgotten": "The separation model was removed from this device",
      "stm.keepOpen": "Keep Studio open. If it closes, the next separation of this sound goes on where it stopped.",
      "stm.prep": "Preparing the sound…",
      "stm.dl": "Downloading the model, {n}%",
      "stm.working": "Separating: {n}%",
      "stm.left": "Separating: {n}%, about {t} left",
      "stm.save": "Saving {name}…",
      "stm.done": "Separated into {n} tracks",
      "stm.stopped": "Stopped. The next separation of this sound goes on from there.",
      "stm.k.vocals": "Vocals",
      "stm.k.drums": "Drums",
      "stm.k.bass": "Bass",
      "stm.k.other": "Other",
      "stm.k.inst": "Instrumental",
      "vc.btn": "Clean voice…",
      "vc.title": "Clean the voice",
      "vc.strength": "How much noise to remove",
      "vc.k.gentle": "Gentle",
      "vc.k.medium": "Medium",
      "vc.k.full": "Full",
      "vc.all": "Every voice of this project ({n} sounds)",
      "vc.preview": "Listen to 10 seconds:",
      "vc.before": "Before",
      "vc.after": "After",
      "vc.previewing": "Cleaning 10 seconds…",
      "vc.how": "Takes background noise (hum, hiss, fans, traffic, the room) out of speech. It is made for voices: on music it can harm the sound. The cleaned sound is a new file and the clips play it; the original stays on the disk and Undo brings it back. It runs on this device with DeepFilterNet3 (MIT); nothing is uploaded.",
      "vc.download": "The first time, about {mb} MB is downloaded once and kept on this device.",
      "vc.time": "On this device it takes about {t}.",
      "vc.sec": "{n} s", "vc.timeLt": "On this device it takes less than a minute.",
      "vc.min": "{n} min",
      "vc.go": "Clean",
      "vc.prep": "Preparing the sound…",
      "vc.dl": "Downloading the cleaner… {n}%",
      "vc.working": "Cleaning… {n}%",
      "vc.left": "Cleaning… {n}% (about {t} left)",
      "vc.save": "Saving {name}…",
      "vc.done": "Voice cleaned ({n}). Undo brings the original back.",
      "vc.stopped": "Cleaning stopped",
      "vc.forget": "Remove the cleaner",
      "vc.forgotten": "The voice cleaner was removed from this device",
      "vc.name": "{name} (clean)",
      "vc.keepOpen": "Keep Studio open until it is done.",
      "vc.err.download": "The cleaner could not be downloaded. Check the connection and try again.",
      "vc.err.hash": "The download was damaged. Try again.",
      "vc.err.quota": "There is not enough room on this device.",
      "vc.err.memory": "This device ran out of memory. Close other apps or clean a shorter sound.",
      "vc.err.unavailable": "The voice cleaner is not available yet.",
      "vc.err.missing": "The sound file is not on this device.",
      "vc.err.moved": "Another project was opened, so nothing was changed.",
      "vc.err.long": "A sound over 3 hours cannot be cleaned.",
      "vc.err.engine": "This did not work on this device.",
      "vc.err.cancelled": "Stopped",
      "vc.err.empty": "There is nothing to work on.",
      "tm.btn": "To MIDI…",
      "tm.hum": "Hum or whistle to MIDI…",
      "tm.title": "Turn sound into MIDI notes",
      "tm.humHint": "Press Record and hum, whistle or sing a melody (up to 60 seconds). The notes go to the playhead.",
      "tm.rec": "Record",
      "tm.stop": "Stop",
      "tm.again": "Record again",
      "tm.kind": "What is playing",
      "tm.k.melody": "A melody (voice, whistle, one line)",
      "tm.k.poly": "Chords (piano, guitar)",
      "tm.sens": "How many notes",
      "tm.s2": "Fewer",
      "tm.s3": "Normal",
      "tm.s4": "More",
      "tm.quant": "Snap to the grid",
      "tm.q0": "Off",
      "tm.q8": "Eighths",
      "tm.q16": "Sixteenths",
      "tm.inst": "Instrument",
      "tm.how": "The notes go on a new instrument track; the sound itself does not change. Drums do not become notes, and one instrument at a time works best. Export MIDI on the new clip saves a .mid file. It runs on this device with Basic Pitch (Spotify, Apache-2.0); nothing is uploaded.",
      "tm.download": "The first time, 0.2 MB is downloaded once and kept on this device.",
      "tm.go": "Make notes",
      "tm.working": "Listening… {n}%",
      "tm.done": "{n} notes on a new instrument track",
      "tm.doneCut": "The first {max} notes are on a new instrument track (a clip holds up to {max})",
      "tm.track": "{name} (MIDI)",
      "tm.humName": "Hummed melody",
      "tm.tracks": "A new track is needed and the project has {max}. Delete a track first.",
      "tm.long": "A clip over {n} minutes cannot be turned into notes. Split it first.",
      "tm.err.empty": "No notes were heard. Try More, or a clearer recording.",
      "tm.err.mic": "The microphone could not be used. Allow it for orOS and try again.",
      "stm.err.download": "The model could not be downloaded. Check the connection and try again.",
      "stm.err.hash": "The downloaded model was not the right file, so it was not kept. Try again later.",
      "stm.err.quota": "There is not enough space on this device for the model or the parts.",
      "stm.err.long": "This sound is too long to separate.",
      "stm.err.memory": "This device ran out of memory. Close other apps and tabs and try again.",
      "stm.err.unavailable": "Separation is not available in this version yet.",
      "stm.err.missing": "This clip's sound is not on this device yet.",
      "stm.err.moved": "The project changed while separating. Nothing was added.",
      "stm.err.engine": "The separation stopped with an error. Try again.",
      "lic.badUrl": "The link must start with http:// or https://", "lic.saved": "Sound info saved",
      "cr.sec": "Credits", "cr.hint": "This song uses sounds whose licences ask for the author to be named. Put this text where you publish it.",
      "cr.hintAll": "Where the song's sounds come from:", "cr.copy": "Copy", "cr.save": "Save as text", "cr.copied": "Credits copied",
      "cr.head": "Sounds in “{name}”:", "cr.line": "“{title}”", "cr.by": "by {by}", "cr.lic": "licence: {lic}",
      "toast.undo": "Undo", "toast.file": "Saved", "toast.missing": "Some audio is not on this device yet", "toast.fetching": "Downloading the song's sounds from orOS Drive…",
      "oros.sec": "orOS file", "oros.save": "Save as orOS file (.orosstudio)", "oros.open": "Open orOS file…",
      "oros.folder": "Unzipped orOS folder…", "oros.hint": "One file with the whole project: tracks, clips, notes, effects, automation and the audio.",
      "oros.reading": "Reading the audio… {n}%", "oros.packing": "Packing the project… {n}%", "oros.opening": "Opening {name}… {n}%",
      "oros.copying": "Copying the audio to the disk… {n} of {m}", "oros.opened": "Opened as a new project: {name}",
      "oros.newer": "This file was made by a newer orOS. Update orOS to open it.", "oros.bad": "{name} is not a Studio project orOS can read",
      "oros.missing": "{n} audio files are not on this device yet, so they were left out", "oros.fail": "The orOS file could not be made",
      "oros.w.tempo": "Tempo", "oros.w.length": "Length", "oros.w.audio": "Audio", "oros.w.inst": "Instrument", "oros.w.clips": "clips",
      "oros.w.notes": "notes", "oros.w.muted": "muted", "oros.w.solo": "solo", "oros.w.markers": "Markers",
      "toast.noMic": "No microphone or input could be opened", "toast.recMax": "A take is at most 30 minutes",
      "toast.recSaved": "Take saved on {name}", "toast.recFail": "The take could not be saved",
      "toast.armed": "Recording goes to {name}", "toast.noRec": "This browser cannot record here",
      "toast.recEmpty": "Nothing was recorded",
      "live.playing": "Playing", "live.stopped": "Stopped", "live.recording": "Recording",
      "fx.btn": "FX", "fx.open": "Effects", "fx.openMaster": "Master effects", "fx.title": "Effects: {name}",
      "fx.empty": "No effects yet. Add one: they play in order, top to bottom.", "fx.addBtn": "+ Effect", "fx.add": "Add",
      "fx.search": "Search effects", "fx.none": "No effect matches.", "fx.on": "On", "fx.remove": "Remove",
      "fx.removed": "Effect removed", "fx.max": "A chain has up to {n} effects", "fx.controls": "All controls",
      "fx.gfx": "{name} interface", "fx.unknown": "Unknown effect ({id})",
      "fx.unknownHint": "This effect comes from a newer Studio. It is kept, but does not play here.",
      "fx.cat1": "One Slider", "fx.cat2": "Essentials", "fx.cat3": "Advanced", "fx.catAssist": "Assisted", "fx.catMidi": "MIDI", "fx.catInst": "Instruments",
      "fx.noFile": "No file", "fx.chooseFile": "Choose file", "fx.tunHas": "User {n}: {name}", "fx.tunNone": "User {n}: no Scala file in this song (plays Equal)",
      "fx.tunLoad": "Load Scala file", "fx.tunWhere": "Load one under All controls › Tuning.", "fx.tunDrop": "Remove", "fx.tunSet": "User {n} of this song: {name}",
      "fx.tunBad": "{name}: not a Scala scale NULL can read", "fx.tun12": "{name}: NULL plays scales of 12 notes only", "fx.failed": "{name} stopped: it is bypassed",
      "fx.noCatalog": "The effects could not be loaded.", "fx.credit": "Effects: NULL JSFX by Christos Koulaxizis (nulljsfx.tech), MIT License.",
      "rm.title": "Remote control", "rm.sec": "Remote control", "rm.host": "Connect a tablet or phone", "rm.join": "Control Studio on another device",
      "rm.hint": "On the tablet or phone, scan the QR code with the camera or the Remote for orOS Studio app, or open Studio › Settings › Control Studio on another device and type this code.",
      "rm.start": "Show a code", "rm.newCode": "New code", "rm.stop": "Disconnect", "rm.off": "Not connected.",
      "rm.connecting": "Connecting…", "rm.waitRemote": "Waiting for the tablet or phone…", "rm.waitHost": "Looking for Studio on the PC with this code…",
      "rm.direct": "Connected directly (same network).", "rm.relay": "Connected through the internet (orOS relay).", "rm.closed": "Disconnected.",
      "rm.joined": "A {dev} is now controlling Studio", "rm.dev.tablet": "tablet", "rm.dev.phone": "phone", "rm.dev.computer": "computer",
      "rm.joinTitle": "Control Studio on another device", "rm.joinHint": "On the PC, open Studio › Settings › Connect a tablet or phone, then scan its QR code or type the 6-digit code here.",
      "rm.code": "Code", "rm.go": "Connect", "rm.badCode": "Type the 6 digits shown on the PC.", "rm.exit": "Stop controlling",
      "rm.scan": "Scan the QR code", "rm.scanStop": "Stop the camera", "rm.scanHint": "Point the camera at the QR code on the PC.",
      "rm.scanNo": "The camera could not start. Type the code instead.", "rm.scanBad": "This QR code is not from Studio.",
      "rp.pads": "Pads", "rp.keys": "Keys", "rp.open": "Play {name}", "rp.title": "Play: {name}", "rp.hint": "Plays the track's NULL instrument on the PC. On a pad, higher is louder. While this track records MIDI, what you play is recorded.", "rp.d36": "Kick", "rp.d37": "Rim", "rp.d38": "Snare", "rp.d39": "Clap", "rp.d40": "Snare 2", "rp.d41": "Low Tom", "rp.d42": "Closed Hat", "rp.d43": "Low Tom 2", "rp.d44": "Pedal Hat", "rp.d45": "Mid Tom", "rp.d46": "Open Hat", "rp.d47": "Mid Tom 2", "rp.d48": "High Tom", "rp.d49": "Crash", "rp.d50": "High Tom 2", "rp.d51": "Ride",
      "rm.badge.direct": "Direct", "rm.badge.relay": "Via internet", "rm.badge.lost": "Reconnecting…",
      "rm.noProject": "No project open on the PC", "rm.empty": "The project on the PC has no tracks yet.", "rm.fxOn": "on", "rm.fxOff": "bypassed",
      "rm.pos": "Position in the song", "rm.privacy": "The link is encrypted with this code and the orOS relay only passes it on. Studio asks you here before any device can control it.",
      "rm.fxFile": "Files for effects are chosen on the PC.", "rm.ask": "A {dev} wants to control Studio. Allow it only if it is yours.", "rm.allow": "Allow", "rm.deny": "Deny", "rm.waitOk": "Found Studio. Press Allow on the PC…", "rm.denied": "The PC did not allow this device. Ask for a new code.",
      "fx.n": "{n} effects", "fx.n1": "1 effect",
      "toast.tooBig20": "{name} is larger than 20 MB", "toast.noFx": "This browser cannot run the effects",
      "fx.key": "Key input (sidechain)", "fx.keyNone": "None",
      "fx.par": "Parallel with the effect before", "fx.parHint": "Runs beside the effect above: both hear the same sound and their outputs are added.",
      "fx.km": "The key's level moves", "fx.kmAlso": "The key's level also moves", "fx.kmNone": "Nothing",
      "fx.kmHint": "This effect has no key input of its own: pick a control and the key track's level moves it, e.g. a gain that dips when the kick plays.",
      "fx.kmDepth": "Depth", "fx.kmAttack": "Attack", "fx.kmRelease": "Release",
      "fx.keyHint": "The effect listens to that track, after its effects and before its fader, so a muted track still works as the key.",
      "sec.format": "Format", "fmt.wav": "WAV", "fmt.flac": "FLAC", "fmt.mp3": "MP3", "fmt.opus": "Opus (OGG)", "sec.kbps": "Bitrate", "kbps": "{n} kbit/s",
      "export.encoding": "Encoding… {n}%", "export.part": "Mixing part {i} of {n}…", "export.opusLong": "Opus is made for mixes of up to an hour. Choose MP3 or WAV for a longer one.", "export.noOpus": "This browser cannot make Opus files. Chrome, Edge and Firefox can.",
      "export.opusRate": "Opus files are always 48 kHz.", "export.mp3Hint": "192 kbit/s or more keeps a mix close to the WAV. For speech 64–96 kbit/s is enough.", "export.flacHint": "FLAC keeps every sample of the WAV, at about half its size. 16-bit is enough for listening; 24-bit for further mixing.", "export.flacLong": "FLAC is made here for mixes of up to an hour. Choose WAV or MP3 for a longer one.",
      "toast.exportFail": "The export did not finish",
      "toast.lateFail": "This part of Studio could not load. Check the connection and try again",
      "ld.title": "Loudness", "ld.open": "Loudness…", "ld.m": "Momentary", "ld.s": "Short-term", "ld.i": "Integrated", "ld.lra": "Range", "ld.tp": "True peak",
      "ld.hint": "Measured as the listener hears the master, by EBU R128. The live numbers count while the song plays.",
      "ld.target": "Target", "ld.reset": "Reset", "ld.song": "Measure the song", "ld.file": "Measure a file…",
      "ld.busy": "Measuring… {n}%", "ld.mixing": "Mixing the song…", "ld.fail": "That could not be measured.", "ld.empty": "There is nothing to measure yet.",
      "ld.colSong": "This song", "ld.colFile": "{name}", "ld.colRef": "Reference",
      "ld.r.i": "Integrated (LUFS)", "ld.r.lra": "Range (LU)", "ld.r.smax": "Loudest 3 s (LUFS)", "ld.r.tp": "True peak (dBTP)", "ld.r.sp": "Sample peak (dBFS)",
      "ld.r.rms": "RMS (dBFS)", "ld.r.floor": "Noise floor (dBFS)", "ld.r.dur": "Length",
      "ld.t.spotify": "Spotify (-14 LUFS)", "ld.t.apple": "Apple Music (-16 LUFS)", "ld.t.youtube": "YouTube (-14 LUFS)", "ld.t.podcast": "Podcast (-16 LUFS)",
      "ld.t.ebu": "Broadcast, EBU R128 (-23 LUFS)", "ld.t.acx": "Audiobook: ACX (Audible)", "ld.t.storytel": "Audiobook: Storytel", "ld.t.custom": "Custom: your own LUFS and true peak", "ld.customName": "your target", "ld.cI": "Target loudness (LUFS)", "ld.cTp": "True peak limit (dBTP)", "ld.v.cNone": "Play the song or measure it to see how far it is from {to} LUFS.", "ld.v.cDown": "It is {n} dB louder than your target.", "ld.v.cUp": "It is {n} dB quieter than your target.", "ld.v.cSame": "It is at your target.", "ld.match": "Match the target", "ld.matchStop": "Stop", "ld.matchNo": "Cancel", "ld.matchAddYes": "Add and match", "ld.matchAdd": "The master has no NULL Maximizer that is on. Add one at the end of the master (Ceiling {c} dBTP, True Peak on) and match?", "ld.matchPass": "Pass {n} of {m}:", "ld.matchDone": "Matched in {n} passes: {i} LUFS, true peak {tp} dBTP. Maximizer Input Gain {g0} → {g1} dB. Undo takes it all back.", "ld.matchDone1": "Matched in 1 pass: {i} LUFS, true peak {tp} dBTP. Maximizer Input Gain {g0} → {g1} dB. Undo takes it all back.", "ld.matchNear": "After {n} passes: {i} LUFS (target {to}), true peak {tp} dBTP. Maximizer Input Gain {g0} → {g1} dB. Press Match again to go on.", "ld.matchHi": "Input Gain is at +12 dB: the song reaches {i} LUFS. Raise the tracks or the master, then match again.", "ld.matchLo": "Input Gain is at -12 dB: the song is still at {i} LUFS. Lower the tracks or the master, then match again.", "ld.matchFull": "The master chain is full: remove an effect so a NULL Maximizer fits.", "ld.matchStopped": "Stopped: the Maximizer is as it was.", "ld.matchFail": "That did not work: the Maximizer is as it was.", "ld.matchRpp": "This song is a REAPER project: add NULL Maximizer at the end of the master in REAPER first, then match here (a new effect would stay in Studio only).",
      "ld.v.down": "{p} will play it {n} dB quieter.", "ld.v.up": "{p} will play it {n} dB louder.", "ld.v.same": "{p} will play it as it is.",
      "ld.v.peak": "The true peak is above {n} dBTP: it may distort after the service encodes it.", "ld.v.none": "Play the song or measure it to see how {p} will play it.",
      "ld.v.spec": "Measure the song to check it against {p}.", "ld.v.specOk": "Everything {p} checks passes.", "ld.v.specBad": "{n} of the checks for {p} do not pass yet.", "ld.v.specBad1": "1 of the checks for {p} does not pass yet.",
      "ld.c.rms": "RMS {v} dBFS (needs {lo} to {hi})", "ld.c.peak": "Peak {v} dB (at most {hi})", "ld.c.floor": "Noise floor {v} dBFS (at most {hi})",
      "ld.c.head": "Room tone at the start {v} s ({lo} to {hi} s)", "ld.c.tail": "Room tone at the end {v} s ({lo} to {hi} s)",
      "ld.c.zero": "Digital silence {v} s (use room tone instead)", "ld.c.dur": "Length {v} min (at most {hi} min)", "ld.c.clip": "Clipped samples: {v}",
      "ld.c.gain": "To reach RMS {to} dBFS it needs {g} dB.", "ld.c.limit": "Its peaks would then pass {hi} dB, so a limiter has to catch them.",
      "ld.c.noisy": "Its noise floor would rise to {f} dBFS: reduce the noise first.",
      "ld.ref": "Reference track", "ld.refHint": "Compare with a song you like: its numbers stand next to yours, and it plays at your song's loudness so you hear only the difference in sound.",
      "ld.refPick": "Choose a reference…", "ld.refPlay": "Play it at the song's loudness", "ld.refStop": "Stop the reference", "ld.refDrop": "Remove",
      "ld.refNoMatch": "Measure the song first, so the reference can play at its loudness.", "ld.refGain": "The reference plays {n} dB {dir}.", "ld.louder": "louder", "ld.quieter": "quieter",
      "bk.deliver": "Check and deliver", "bk.aac": "M4B for the book", "bk.aacN": "{n} kbit/s AAC, mono, 44.1 kHz", "bk.m4b": "One M4B with chapters", "bk.m4bMixing": "Mixing {i} of {n}: {name}…", "bk.m4bEncoding": "Encoding {i} of {n}: {name}", "bk.m4bEmpty": "Every part is empty: there is nothing to export.", "bk.m4bDone": "{name} is in {path} on the orOS disk: {d}, {n} chapters.", "bk.dur": "Write the length to Publishing ({n} min)", "bk.durSame": "Publishing has this length ({n} min)", "bk.check": "Check all", "bk.checking": "Checking {i} of {n}: {name}…", "bk.norm": "Normalise all", "bk.norming": "Normalising {i} of {n}: {name}…", "bk.normDone": "Every part is at RMS -20 dBFS, its peaks held at -3.5 dB", "bk.normHint": "Normalising adds a gain and the NULL Limiter (true peak, -3.5 dB) at the end of each part's master chain. The recordings stay as they are, and Remove normalising takes both out again.", "bk.unnorm": "Remove normalising", "bk.sample": "Use this chapter's loop as the retail sample", "bk.sampleSet": "Retail sample: {name}, {a} to {b}", "bk.sampleNone": "No retail sample yet: set a loop of 1 to 5 minutes in a chapter and press the button.", "bk.sampleBad": "Set a loop of 1 to 5 minutes in a chapter of this book first.", "bk.kbps": "MP3 for the book", "bk.kbpsN": "{n} kbit/s CBR, mono, 44.1 kHz", "bk.export": "Export the book", "bk.exporting": "Exporting {i} of {n}: {name}…", "bk.exported": "{n} files are in {path} on the orOS disk, with report.txt.", "bk.exportDone": "The book is exported", "bk.emptyPart": "{name} is empty: it was left out.", "bk.noCover": "No cover: link the book to a Publishing title with a cover.", "bk.missing": "Some sounds of “{name}” are not on this device yet.", "bk.fullFx": "The master chain of “{name}” is full.", "bk.failPart": "“{name}” could not be mixed.", "bk.st.ok": "{spec}: passes", "bk.st.bad": "{spec}: {n} checks do not pass", "bk.st.bad1": "{spec}: 1 check does not pass", "bk.st.old": "changed since the check", "bk.sumOk": "Every part passes {spec}.", "bk.sumBad": "{n} parts do not pass {spec} yet. Open one and its Loudness window shows what to fix.", "bk.sumBad1": "1 part does not pass {spec} yet. Open it and its Loudness window shows what to fix.", "ld.go": "Go there",
      "bk.view": "Show", "bk.songs": "Songs", "bk.books": "Books", "bk.new": "New book", "bk.all": "All books", "bk.empty": "No books yet. A book is a row of chapters, each one a project of its own, with opening and closing credits.", "bk.nameAsk": "Name of the book", "bk.rename": "Rename", "bk.desc": "{n} chapters · {t} · {spec}", "bk.pub": "Title in Publishing", "bk.pubNone": "None (fill in below)", "bk.pubInfo": "Author: {a} · Narrator: {n} · Audiobook ISBN: {isbn}", "bk.pubMissing": "That title is no longer in Publishing.", "bk.author": "Author", "bk.narrator": "Narrator", "bk.spec": "Requirements", "bk.spec.acx": "ACX (Audible)", "bk.spec.storytel": "Storytel", "bk.parts": "Chapters", "bk.open": "Opening credits", "bk.close": "Closing credits", "bk.chapterN": "Chapter {n}", "bk.addCh": "New chapter", "bk.partDesc": "{k} · {t}", "bk.k.open": "Opening", "bk.k.close": "Closing", "bk.k.chapter": "Chapter {n}", "bk.up": "Move up", "bk.down": "Move down", "bk.delCh": "Delete", "bk.openPart": "Open", "bk.rt": "Room tone", "bk.rtHint": "Record about 30 seconds of the quiet room with the same microphone and settings, select that clip and press the button below. Gaps between takes are then filled with it, because ACX rejects digital silence.", "bk.rtUse": "Use the selected clip as room tone", "bk.rtNone": "No room tone yet.", "bk.rtOk": "Room tone {d} s, noise floor {f} dBFS: the room is quiet enough.", "bk.rtBad": "Room tone {d} s, noise floor {f} dBFS: above -60 dBFS, so the recordings will be too noisy. Quieten the room, or try NULL Noise Reduction or Gate.", "bk.rtShort": "Select an audio clip of at least 5 seconds first.", "bk.rtSaved": "Room tone saved", "bk.fill": "Fill the gaps in “{name}”", "bk.fillNone": "Fill the gaps of a chapter", "bk.filled": "{n} gaps filled with room tone", "bk.noGaps": "There are no gaps to fill", "bk.notChapter": "Open a chapter of this book first.", "bk.needRt": "Choose the room tone first.", "bk.rtTrack": "Room tone", "bk.voice": "Voice", "bk.del": "Delete book", "bk.deleted": "Book deleted", "bk.maxBooks": "You have {n} books, more do not fit", "bk.maxCh": "Books hold up to {n} chapters together", "bk.flac": "Saving the take (FLAC)… {n}%", "bk.sub": "{book} · {part}", "bk.fail": "That did not work",
      "btn.toMusic": "Add to Music", "btn.sendApp": "Send to an app…", "btn.toLyrics": "Sync lyrics", "toast.toMusic": "Added to Music", "toast.toMusicFail": "Could not add it to Music",
      "btn.ringtone": "Make a ringtone", "toast.ringNoNotes": "Ringtone Composer needs notes: add an instrument track.",
      "au.btn": "A", "au.show": "Automation", "au.title": "Automation: {name}", "au.param": "Parameter",
      "au.vol": "Volume", "au.pan": "Pan", "au.on": "Lane on", "au.delPt": "Delete point", "au.clear": "Clear lane",
      "au.hint": "Tap or click to add a point", "au.pt": "Point at {t}: {v}", "au.lane": "Automation of {name}",
      "au.cleared": "Lane cleared", "au.max": "A track has up to {n} lanes", "au.maxPts": "A lane has up to {n} points",
      "au.auto": "automated", "au.used": "{name} (has points)",
      "btn.keys": "Keyboard", "kb.connect": "Connect MIDI keyboard", "kb.none": "No MIDI keyboard is connected. Plug one in, or play the keys below.",
      "kb.inputs": "MIDI: {names}", "kb.noMidi": "This browser has no Web MIDI (Chrome and Edge do). The keys below still play.",
      "kb.denied": "MIDI was not allowed. The keys below still play.", "kb.sound": "Sound", "kb.vol": "Synth volume",
      "kb.octDown": "Octave down", "kb.octUp": "Octave up", "kb.keys": "Piano keys", "kb.oct": "Octave {n}",
      "kb.rec": "On an instrument track, Record records the notes you play into a MIDI clip. On an audio track, while this panel is open, it records the synth as audio.",
      "snd.piano": "Piano", "snd.epiano": "Electric piano", "snd.organ": "Organ", "snd.strings": "Strings", "snd.lead": "Lead synth", "snd.bass": "Bass",
      "snd.drums": "Drum kit",
      "toast.recSynth": "Recording the synth on {name}",
      "tk.title": "Add a track", "tk.audio": "Audio track", "tk.audioHint": "For recordings and audio files.",
      "tk.inst": "Instrument track", "tk.instHint": "Notes you can edit, played by a built-in instrument.", "tk.loops": "Browse loops",
      "mi.inst": "Instrument", "mi.track": "Instrument track: {inst}", "mi.newClip": "New clip", "mi.editNotes": "Edit notes",
      "mi.exportMidi": "Export MIDI", "mi.importMidi": "Import MIDI", "mi.clip": "MIDI clip", "mi.target": "Plays {name}",
      "fs.title": "Free sounds", "fs.hint": "Single sounds (drums, cymbals, small percussion) from VSCO 2 CE, CC0: free for any use, no credit needed. Add one and it becomes an audio clip at the playhead.",
      "fs.play": "Listen", "fs.stop": "Stop", "fs.add": "Add", "fs.loading": "Loading the list…", "fs.none": "The list could not be downloaded. Try again when online.",
      "fs.fail": "{name} could not be downloaded.",
      "br.btn": "Plugin on this computer", "br.title": "Your plugins (VST3, CLAP)", "br.offHint": "orOS Bridge is a small free program for Windows and Linux that lets Studio use the VST3 and CLAP plugins on this computer, the ones you bought too. Install it, start it, then press Connect.", "br.get": "Get orOS Bridge", "br.connect": "Connect", "br.connecting": "Connecting to orOS Bridge…", "br.pairHint": "orOS Bridge now shows a 6-digit code. Type it here once; this browser remembers the pairing.", "br.code": "Code from orOS Bridge", "br.pair": "Pair", "br.badCode": "Wrong code. orOS Bridge shows a new one.", "br.plugin": "Plugin", "br.instruments": "Instruments (play the notes)", "br.effects": "Effects (process the sound)", "br.scan": "Look for plugins", "br.scanning": "Looking for plugins… this can take a minute.", "br.none": "No plugins found. Install VST3 or CLAP plugins in their usual folders and press Look for plugins.", "br.window": "Show its window", "br.freeze": "Freeze to audio", "br.hint": "Set the sound in the plugin's window, then Freeze: the track plays through the plugin into a new audio track and the original is muted.", "br.again": "Frozen through {name}. Freeze again to replace the audio with the plugin's current sound.", "br.opening": "Opening {name}…", "br.rendering": "Rendering through the plugin… {n}%", "br.done": "Frozen: {name}", "br.fail": "The plugin could not render. Nothing was changed.", "br.lost": "orOS Bridge closed. Start it again and press Connect.", "br.nx": "A track with a NULL instrument cannot go through a plugin yet.", "br.empty": "This track has nothing to play.", "br.gone": "The track this one was frozen from has been deleted.",
      "smp.group": "{cat} (download)", "smp.cat.Keys": "Keys", "smp.cat.Strings": "Strings", "smp.cat.Woodwinds": "Woodwinds",
      "smp.cat.Brass": "Brass", "smp.cat.Percussion": "Percussion", "smp.loading": "Downloading {name}…", "smp.step": "Downloading {name}: {n} of {total}",
      "smp.ready": "{name} is ready", "smp.fail": "{name} could not be downloaded. The built-in sound plays until it can.",
      "smp.exportFail": "An instrument could not be downloaded, so the song was not exported. Try again when online.",
      "smp.credit": "{name} (instrument)",
      "smp.import": "Import SFZ instrument", "smp.list": "Instruments on this device", "smp.mine": "Imported",
      "smp.listHint": "Downloaded instruments stay on this device for offline use. Remove one to free space: it downloads again when a track needs it.",
      "smp.none": "No instrument has been downloaded yet.", "smp.remove": "Remove", "smp.removed": "{name} removed from this device",
      "smp.size": "{mb} MB", "smp.imported": "Imported {name}: {n} samples", "smp.skipped": "Left out, not found or not readable: {n}",
      "smp.noSfz": "Choose a folder (or files) with an .sfz file and its samples.", "smp.bad": "This .sfz has no sample Studio can play.",
      "smp.tooBig": "This instrument is larger than {mb} MB.", "smp.noDisk": "Importing an instrument needs the orOS disk (open Studio inside orOS).",
      "smp.importing": "Importing {name}…", "smp.importFail": "The instrument could not be imported.", "smp.userNote": "Imported instruments are on the orOS disk in Studio/instruments and sync like your audio files.",
      "mi.recMidi": "Recording notes on {name}", "mi.recSaved": "{n} notes recorded on {name}",
      "mi.imported": "Imported {n} notes from {name}", "mi.badMidi": "{name} is not a MIDI file Studio can read",
      "mi.noNotes": "{name} has no notes", "mi.notesN": "{n} notes", "mi.dbl": "Double-click or double-tap an empty spot to add a clip",
      "pr.title": "Notes: {name}", "pr.draw": "Draw", "pr.select": "Select", "pr.tool": "Tool", "pr.grid": "Grid",
      "pr.g4": "1/4", "pr.g8": "1/8", "pr.g16": "1/16", "pr.g32": "1/32", "pr.g8t": "1/8 triplet", "pr.g16t": "1/16 triplet", "pr.goff": "Free",
      "pr.quant": "Quantize", "pr.vel": "Velocity", "pr.copy": "Copy", "pr.paste": "Paste", "pr.del": "Delete notes", "pr.all": "Select all",
      "pr.import": "Import MIDI", "pr.export": "Export MIDI", "pr.keys": "Pitches", "pr.area": "Notes", "pr.velLane": "Velocity",
      "pr.note": "{name}, bar {bar} beat {beat}, {len} beats, velocity {v}", "pr.nSel": "{n} selected", "pr.nNotes": "{n} notes",
      "pr.deleted": "{n} notes deleted", "pr.copied": "{n} notes copied", "pr.noSel": "Select notes first", "pr.nothing": "Copy notes first",
      "pr.max": "A clip has up to {n} notes", "pr.quantized": "{n} notes quantized", "pr.play": "Play from the clip",
      // STUDIO-DAW D5: the MIDI editor
      "pr.erase": "Erase", "pr.splitT": "Split", "pr.dock": "Dock under the tracks", "pr.more": "More tools",
      "pr.qs": "Strength %", "pr.sw": "Swing %", "pr.hum": "Humanize", "pr.feel": "Feel", "pr.feel.tight": "Tight", "pr.feel.medium": "Medium", "pr.feel.loose": "Loose", "pr.feel.lofi": "Lo-fi", "pr.feel.laiko": "Laïko", "pr.leg": "Legato", "pr.glue": "Glue",
      "pr.tr": "Transpose", "pr.tdn12": "−8ve", "pr.tdn": "−1", "pr.tup": "+1", "pr.tup12": "+8ve",
      "pr.tdn12L": "Octave down", "pr.tdnL": "Semitone down", "pr.tupL": "Semitone up", "pr.tup12L": "Octave up",
      "pr.key": "Key", "pr.scale": "Scale", "pr.scOff": "No scale", "pr.fit": "Fit to scale",
      "pr.sc.major": "Major", "pr.sc.minor": "Minor", "pr.sc.harm": "Harmonic minor", "pr.sc.dorian": "Dorian",
      "pr.sc.mixo": "Mixolydian", "pr.sc.penta": "Pentatonic", "pr.sc.mpenta": "Minor pentatonic", "pr.sc.blues": "Blues",
      "pr.ghost": "Other notes", "pr.gh.off": "Hidden", "pr.gh.track": "This track", "pr.gh.all": "All tracks",
      "pr.chords": "Chords", "pr.step": "Step input", "pr.lane": "Lane under the notes",
      "pr.l.mod": "Mod wheel (CC 1)", "pr.l.vol": "Volume (CC 7)", "pr.l.pan": "Pan (CC 10)", "pr.l.expr": "Expression (CC 11)",
      "pr.l.sus": "Sustain (CC 64)", "pr.l.bend": "Pitch bend", "pr.l.prog": "Program change", "pr.l.other": "Other controllers",
      "pr.humanized": "{n} notes humanized", "pr.legato": "Legato", "pr.glued": "Notes glued", "pr.noGlue": "Select two or more notes of one pitch to glue",
      "pr.transposed": "Transposed {n}", "pr.fitted": "Notes fitted to the scale", "pr.split": "Note split",
      "pr.stepOn": "Step input: play notes on a MIDI keyboard or the on-screen keys; arrows move the step",
      "pr.hint": "Draw: tap or click to add a note, drag its right end to make it longer. Select: drag a box, or tap notes. Drag notes to move them; double-click one to delete it. Erase: drag over notes. Split: click a note where it should break. Keys: E erase, X split, G glue, L legato, H humanize, I step input.",
      "lp.btn": "Loops", "lp.title": "Loops", "lp.genre": "Style", "lp.allGenres": "All styles", "lp.tempo": "Tempo", "lp.anyTempo": "Any tempo",
      "lp.slow": "Slow (under 90)", "lp.mid": "Medium (90–119)", "lp.fast": "Fast (120 and up)", "lp.all": "All", "lp.kind": "Kind",
      "lp.kdrums": "Drums", "lp.kbass": "Bass", "lp.kkeys": "Keys",
      "lp.gpop": "Pop", "lp.grock": "Rock", "lp.ghiphop": "Hip hop", "lp.ghouse": "House", "lp.gfunk": "Funk", "lp.glofi": "Lo-fi", "lp.glatin": "Latin", "lp.gballad": "Ballad",
      "lp.name": "{genre} {kind} {n}", "lp.meta": "{n} bars · {bpm} BPM · {inst}", "lp.meta1": "1 bar · {bpm} BPM · {inst}",
      "lp.play": "Listen", "lp.stop": "Stop", "lp.add": "Add at the playhead", "lp.drag": "Drag onto a track",
      "lp.hint": "Drag a loop onto a track, or press + to add it at the playhead. Loops play at the project's tempo.",
      "lp.none": "No loop matches.", "lp.added": "{name} added to {track}",
      "dr.kick": "Kick", "dr.snare": "Snare", "dr.rim": "Rim", "dr.clap": "Clap", "dr.hat": "Hi-hat", "dr.pedal": "Pedal hi-hat", "dr.ohat": "Open hi-hat",
      "dr.crash": "Crash", "dr.ride": "Ride", "dr.shaker": "Shaker", "dr.cow": "Cowbell", "dr.tom1": "Low tom", "dr.tom2": "Mid tom", "dr.tom3": "High tom",
      "as.done": "The Assistant changed {n} things in {d} projects.", "as.done1": "The Assistant changed {n} things in the project.",
      "as.done0": "Nothing needed changing.", "as.files": "Claude's files are ready: {n}.", "as.made1": "The Assistant opened a file as the new project {name}.", "as.bad": "The Assistant's request could not be read. Nothing was changed.",
      "as.undone": "The Assistant's change was undone.", "as.changed": "The project was changed since, so the Assistant's change was not undone.",
      "as.gone": "There is nothing left to undo."
    },
    el: {
      "app.name": "Studio", "proj.untitled": "Έργο χωρίς όνομα", "proj.default": "Έργο {n}",
      "sub.tracks": "{n} κανάλια · {t}", "sub.tracks1": "1 κανάλι · {t}", "sub.none": "Κανένα κανάλι ακόμη",
      "transport.label": "Αναπαραγωγή", "ruler.label": "Χρονολόγιο: κλικ για να μετακινήσεις τον δείκτη, σύρε για να ορίσεις το loop",
      "f.bpm": "Ρυθμός (BPM)", "f.sig": "Χτύποι στο μέτρο", "f.master": "Master",
      "sig.n": "{n}/4", "snap.bar": "Μέτρο", "snap.beat": "Χτύπος", "snap.off": "Ελεύθερα", "snap.lbl": "Κούμπωμα",
      // STUDIO-DAW D2 + D6
      "snap.8": "1/8", "snap.16": "1/16",
      "fade.lin": "Ευθεία", "fade.exp": "Αργή αρχή", "fade.log": "Γρήγορη αρχή", "fade.s": "Καμπύλη S",
      "ed.noRange": "Σύρε πρώτα πάνω στον χάρακα για να σημειώσεις ένα χρονικό διάστημα", "ed.deletedN": "Διαγράφηκαν {n} clip", "ed.cut": "Το χρονικό διάστημα κόπηκε",
      "ed.groupTwo": "Διάλεξε δύο ή περισσότερα clip για να τα ομαδοποιήσεις (Ctrl+κλικ)", "ed.grouped": "Ομαδοποιήθηκαν {n} clip", "ed.ungrouped": "Η ομάδα διαλύθηκε",
      "ed.normalized": "Κανονικοποίηση στα 0 dB", "ed.noGlue": "Κολλάνε μόνο clip MIDI ή διαδοχικά κομμάτια του ίδιου αρχείου ήχου",
      "ed.takeFx": "Εφέ του clip", "ed.selN": "Επιλεγμένα clip: {n}", "ed.props": "Ιδιότητες…", "ed.glue": "Κόλλημα", "ed.reverse": "Ανάποδα", "ed.normalize": "Κανονικοποίηση",
      "ed.sec": "Επεξεργασία", "ed.rk": "Πλήκτρα του REAPER (R επανάληψη, Ctrl+R εγγραφή, Ctrl+D αντίγραφο)", "ed.xf": "Διασταυρούμενο σβήσιμο όταν τα clip επικαλύπτονται",
      "ac.btn": "Ενέργειες", "ac.title": "Ενέργειες και πλήκτρα", "ac.hint": "Όλες οι εντολές του Studio με το όνομά τους. Πάτα μία για να γίνει· πάτα τα πλήκτρα της για να της δώσεις άλλα (πάτα το νέο πλήκτρο, Delete για κανένα, Escape για ακύρωση). Τα πλήκτρα σου μένουν σε αυτή τη συσκευή. Πάτα ? πάνω στο τραγούδι για να ανοίξει η λίστα.", "ac.find": "Βρες μια ενέργεια", "ac.none": "Καμία ενέργεια δεν έχει αυτό το όνομα.", "ac.reset": "Όλα τα πλήκτρα όπως ήταν", "ac.resetDone": "Όλα τα πλήκτρα ξανά όπως ήταν.", "ac.press": "Πάτα ένα πλήκτρο…", "ac.noKey": "χωρίς πλήκτρο", "ac.setKey": "Πλήκτρα για: {name}", "ac.defKey": "Πλήκτρο όπως ήταν", "ac.keySet": "Το {key} κάνει τώρα: {name}.", "ac.keyMoved": "Το {key} κάνει τώρα: {name} (πριν έκανε: {was}).", "ac.keyNone": "Το «{name}» δεν έχει πια πλήκτρο.", "ac.space": "Κενό", "ac.g.tr": "Αναπαραγωγή", "ac.g.ed": "Επεξεργασία", "ac.g.cl": "Clip", "ac.g.tk": "Κανάλι", "ac.g.vw": "Προβολή", "ac.g.mc": "Μακροεντολή", "ac.play": "Αναπαραγωγή ή στοπ", "ac.start": "Στην αρχή", "ac.end": "Στο τέλος του τραγουδιού", "ac.record": "Ηχογράφηση", "ac.loop": "Επανάληψη ναι ή όχι", "ac.metro": "Μετρονόμος ναι ή όχι", "ac.marker": "Σημάδι εδώ", "ac.markNext": "Επόμενο σημάδι ή περιοχή", "ac.markPrev": "Προηγούμενο σημάδι ή περιοχή", "ac.undo": "Αναίρεση", "ac.redo": "Επανάληψη αλλαγής", "ac.selAll": "Επιλογή όλων των clip", "ac.copy": "Αντιγραφή clip", "ac.cut": "Αποκοπή clip", "ac.paste": "Επικόλληση clip στον κέρσορα", "ac.split": "Κόψιμο στον κέρσορα", "ac.splitRange": "Κόψιμο στην επιλογή χρόνου", "ac.dup": "Αντίγραφο των clip", "ac.del": "Διαγραφή", "ac.delAll": "Διαγραφή της επιλογής χρόνου σε όλα τα κανάλια", "ac.group": "Ομαδοποίηση clip", "ac.ungroup": "Κατάργηση ομάδας", "ac.glue": "Ένωση clip", "ac.fadeIn": "Fade in ως τον κέρσορα", "ac.fadeOut": "Fade out από τον κέρσορα", "ac.nudgeL": "Μετακίνηση αριστερά", "ac.nudgeR": "Μετακίνηση δεξιά", "ac.props": "Ιδιότητες του clip", "ac.menu": "Μενού του clip", "ac.cmute": "Σίγαση clip", "ac.clock": "Κλείδωμα clip", "ac.reverse": "Ανάποδα", "ac.normalize": "Κανονικοποίηση", "ac.pitchUp": "Τονικό ύψος +1 ημιτόνιο", "ac.pitchDown": "Τονικό ύψος −1 ημιτόνιο", "ac.rateUp": "Ταχύτητα +1 ημιτόνιο", "ac.rateDown": "Ταχύτητα −1 ημιτόνιο", "ac.rateReset": "Ταχύτητα ξανά 1", "ac.roll": "Επεξεργασία νοτών", "ac.desel": "Καμία επιλογή", "ac.tSolo": "Σόλο στο κανάλι", "ac.tMute": "Σίγαση καναλιού", "ac.tArm": "Κανάλι έτοιμο για ηχογράφηση", "ac.tDup": "Αντίγραφο του καναλιού", "ac.tNext": "Επόμενο κανάλι", "ac.tPrev": "Προηγούμενο κανάλι", "ac.tNew": "Νέο κανάλι", "ac.zoomIn": "Μεγέθυνση", "ac.zoomOut": "Σμίκρυνση", "ac.zoomSel": "Ζουμ στην επιλογή", "ac.zoomFit": "Ζουμ σε όλο το τραγούδι", "ac.snap": "Μαγνήτης ναι ή όχι", "ac.mixer": "Μίκτης", "ac.actions": "Ενέργειες και πλήκτρα", "ac.rhythms": "Ρυθμοί", "rh.btn": "Ρυθμοί", "rh.fail": "Οι Ρυθμοί δεν άνοιξαν. Έλεγξε τη σύνδεση και δοκίμασε ξανά.", "ac.copied": "Αντιγράφηκαν {n} clip.", "ac.pasted": "Επικολλήθηκαν {n} clip.", "ac.empty": "Αντίγραψε πρώτα clip (Ctrl+C).", "ac.noTrack": "Πρόσθεσε πρώτα ένα κανάλι.", "ac.noFit": "Κανένα κανάλι εδώ δεν ταιριάζει σε αυτά τα clip.", "ac.muted": "Το clip σε σίγαση.", "ac.unmuted": "Το clip ακούγεται ξανά.", "ac.locked": "Το clip κλείδωσε.", "ac.unlocked": "Το clip ξεκλείδωσε.", "ac.isLocked": "Ένα κλειδωμένο clip μένει όπως είναι (Shift+L για ξεκλείδωμα).", "ac.isMuted": "σε σίγαση", "ac.isLockedS": "κλειδωμένο", "ac.pitchNow": "Τονικό ύψος {n}", "ac.rateNow": "Ταχύτητα {n}", "ac.audioOnly": "Μόνο για clip ήχου.", "ac.on": "ναι", "ac.off": "όχι", "ac.copyOf": "{name} αντίγραφο", "ac.tDupDone": "Έγινε αντίγραφο: {name}.",
      "fz.freeze": "Πάγωμα", "fz.unfreeze": "Ξεπάγωμα", "fz.again": "Πάγωμα ξανά", "fz.busy": "Πάγωμα του {name}…", "fz.done": "Παγώθηκε: {name}. Τα εφέ του ξεκουράζονται· το Ξεπάγωμα τα επαναφέρει.", "fz.undone": "Το {name} παίζει ξανά μέσα από τα εφέ του.", "fz.fail": "Το κανάλι δεν μπόρεσε να παγώσει. Δεν άλλαξε τίποτα.", "fz.changed": "Το κανάλι άλλαξε όσο πάγωνε: πάγωσέ το ξανά.", "fz.noDisk": "Το πάγωμα χρειάζεται τον δίσκο του orOS.", "fz.stale": "Άλλαξε μετά το πάγωμα: παίζει μέσα από τα εφέ του. Να παγώσει ξανά;", "fz.badge": "Παγωμένο", "fz.no.none": "Διάλεξε πρώτα ένα κανάλι.", "fz.no.folder": "Ένας φάκελος δεν παγώνει: πάγωσε τα κανάλια μέσα του.", "fz.no.bridge": "Αυτό το κανάλι παίζει ένα plugin μέσω του orOS Bridge: χρησιμοποίησε το δικό του Πάγωμα.", "fz.no.nofx": "Αυτό το κανάλι δεν έχει εφέ ή όργανο να παγώσει.", "fz.no.keyed": "Τα εφέ αυτού του καναλιού ακούν ένα άλλο κανάλι (sidechain), οπότε δεν παγώνει μόνο του.", "fz.no.keys": "Τα εφέ ενός άλλου καναλιού ακούν αυτό (sidechain), οπότε δεν παγώνει.", "fz.no.empty": "Αυτό το κανάλι δεν έχει τίποτα να παίξει.", "ac.freeze": "Πάγωμα ή ξεπάγωμα του καναλιού", "ac.perf": "Μετρητής απόδοσης", "ac.visualizer": "Οπτικοποίηση", "vz.btn": "Οπτικοποίηση", "pf.btn": "Απόδοση", "pf.title": "Μετρητής απόδοσης", "pf.hint": "Πόσο κοπιάζουν τα εφέ του Studio όσο παίζει το τραγούδι, όπως ο Performance Meter του REAPER. Μετρά μόνο όσο είναι ανοιχτό αυτό το παράθυρο. Ένα βαρύ κανάλι που παγώνει (από το μενού ⋮ του ή τον πίνακα) παίζει από αρχείο.", "pf.load": "Φόρτος ήχου (εφέ του Studio)", "pf.worst": "Χειρότερο μπλοκ", "pf.drops": "Διακοπές ήχου", "pf.lat": "Καθυστέρηση", "pf.mem": "Μνήμη", "pf.audio": "δεδομένα ήχου {n} MB", "pf.heap": "σελίδα {n} MB", "pf.reset": "Μηδενισμός", "pf.track": "Κανάλι", "pf.share": "Φόρτος", "pf.est": "εκτίμηση", "pf.idle": "Παίξε το τραγούδι για να μετρήσει.", "pf.ms": "{n} ms από {b} ms", "pf.noStats": "δεν το μετρά αυτός ο browser", "lite.ask": "Αυτή η συσκευή δεν προλαβαίνει τα εφέ του τραγουδιού, οπότε ο ήχος σπάει (ακούγεται παραμορφωμένος και βρώμικος). Το ελαφρύ παίξιμο ετοιμάζει μία φορά, σε αυτή τη συσκευή, τον ήχο των {n} πιο βαριών καναλιών και τα παίζει από εκεί. Το τραγούδι δεν αλλάζει.", "lite.go": "Ελαφρύ παίξιμο", "lite.always": "Πάντα σε αυτή τη συσκευή", "lite.no": "Όχι τώρα", "lite.btn": "Ελαφρύ παίξιμο", "lite.off": "Όλα ζωντανά ξανά", "lite.busy": "Ελαφρύ παίξιμο: ετοιμάζω {i} από {n} ({name})…", "lite.done": "Ελαφρύ παίξιμο: {n} κανάλια παίζουν από τον έτοιμο ήχο τους σε αυτή τη συσκευή. Μια αλλαγή σε κάποιο από αυτά το κάνει ξανά ζωντανό.", "lite.fail": "Το ελαφρύ παίξιμο δεν μπόρεσε να ετοιμάσει τα κανάλια: παίζουν ζωντανά.", "lite.mem": "Το ελαφρύ παίξιμο σταμάτησε: η συσκευή δεν έχει άλλη μνήμη για έτοιμα κανάλια.", "lite.none": "Αυτή η συσκευή δεν προλαβαίνει τα εφέ του τραγουδιού, και κανένα κανάλι δεν μπορεί να ετοιμαστεί από πριν (φάκελοι, sidechain και plugins του Bridge μένουν ζωντανά). Σίγασε μερικά κανάλια ή παίξε το τραγούδι σε υπολογιστή.", "lite.badge": "Ελαφρύ", "lite.liveAgain": "Όλα τα κανάλια παίζουν ξανά ζωντανά.", "lite.ready": "Τίποτα να ελαφρύνει: όσα κανάλια μπορούν να ετοιμαστούν είναι έτοιμα.", "ac.lite": "Ελαφρύ παίξιμο", "pm.label": "Λειτουργία κινητού: τα εφέ ετοιμάζονται πριν το παίξιμο", "pm.hint": "Σε μερικά κινητά ο ήχος σπάει όσο ένα εφέ τρέχει ζωντανά. Στη λειτουργία κινητού το Studio ετοιμάζει σε αυτή τη συσκευή τα κανάλια με εφέ πριν παίξει το τραγούδι· fader, pan, σίγαση, solo και sends μένουν ζωντανά. Ανοίγει μόνη της σε οθόνη αφής χωρίς ποντίκι.", "pm.next": "Η λειτουργία κινητού αλλάζει την επόμενη φορά που θα ανοίξει το Studio.", "pm.busy": "Λειτουργία κινητού: ετοιμάζω {i} από {n} ({name})…", "pm.fail": "Λειτουργία κινητού: το {name} δεν ετοιμάστηκε και παίζει χωρίς τα εφέ του.", "pm.dry": "Λειτουργία κινητού: τα {list} παίζουν εδώ χωρίς τα εφέ τους (τα εφέ φακέλου, τα sidechain, τα εφέ του master και τα plugins του Bridge δεν ετοιμάζονται από πριν).", "pm.mem": "Λειτουργία κινητού: η συσκευή δεν έχει άλλη μνήμη για έτοιμα κανάλια, οπότε τα {list} παίζουν χωρίς τα εφέ τους. Σίγασε μερικά κανάλια και παίξε ξανά.", "rt.btn": "Σώσιμο στο REAPER", "ac.rppSave": "Σώσιμο στο έργο του REAPER", "rt.saving": "Σώζω το {name}…", "rt.saved": "Σώθηκε στο {name}: {n} αλλαγές.", "rt.saved1": "Σώθηκε στο {name}: 1 αλλαγή.", "rt.reopened": "Άνοιξε το {name}. Είναι συνδεδεμένο με το αρχείο του στο REAPER.", "rt.nothing": "Τίποτα για γράψιμο: το έργο του REAPER έχει ήδη κάθε αλλαγή.", "rt.tunings": "{n} αρχεία κουρδίσματος γράφτηκαν δίπλα στο .rpp (REAPER: σενάριο orOS Studio › Use this song's tunings).", "rt.changed": "Το {name} άλλαξε στο REAPER αφού το άνοιξε το Studio, οπότε δεν γράφτηκε τίποτα. Άνοιξέ το ξανά από τα Αρχεία για να πάρεις την εκδοχή του REAPER.", "rt.fail": "Το {name} δεν σώθηκε. Δεν άλλαξε τίποτα.", "rt.missing": "Το {name} δεν είναι πια στον δίσκο του orOS.", "rt.off": "Όχι σε τραγούδι του REAPER: το REAPER δεν θα μπορούσε να το παίξει, οπότε το τραγούδι θα ακουγόταν αλλιώς εκεί.", "sk.busy": "Το {name} γίνεται σετ του NULL Sample Keys, για να ακούγεται ίδιο στο REAPER…", "sk.done": "Το {name} παίζει μέσα από το NULL Sample Keys: ο ίδιος ήχος και στο REAPER.", "sk.fail": "Το {name} δεν έγινε σετ του NULL. Δεν άλλαξε τίποτα.", "sk.noDisk": "Το σετ του NULL χρειάζεται τον δίσκο του orOS.", "rt.r.fxfile": "αρχεία που ανοίγει ένα εφέ (κρουστική απόκριση, σετ δειγμάτων σε JSFX)", "rt.keys": "{n} σετ δειγμάτων του NULL γράφτηκαν δίπλα στο .rpp (REAPER: σενάριο orOS Studio › Use this song's sample sets).", "rt.printing": "Τυπώνω {n} clip για το REAPER…", "rt.prints": "{n} clip τυπώθηκαν για το REAPER (Media/orOS print): το REAPER παίζει τον ίδιο ήχο με το Studio· το take από το οποίο ήρθε το καθένα μένει ένα κλικ μακριά.", "rt.copied": "{n} αρχεία αντιγράφηκαν στον φάκελο Media του τραγουδιού.", "rt.kept": "Μένουν μόνο στο Studio: {list}.", "rt.linked": "Συνδέθηκε με το αρχείο του REAPER: το Σώσιμο στο REAPER (Ctrl+S) γράφει εκεί τις αλλαγές σου.", "rt.relinked": "Το αρχείο άλλαξε στο REAPER, οπότε άνοιξε ξανά ως νέο τραγούδι. Το προηγούμενο τραγούδι «{name}» μένει όπως ήταν, χωρίς σύνδεση.", "rt.r.folder": "φάκελοι", "rt.r.order": "η σειρά των καναλιών", "rt.r.send": "αποστολές", "rt.r.lane": "νέες γραμμές αυτοματισμού", "rt.r.newfx": "νέα εφέ", "rt.r.learnt": "ό,τι έμαθε ένα εφέ (προφίλ θορύβου, pattern)", "rt.r.fxorder": "η σειρά των εφέ", "rt.r.fx": "μια ρύθμιση εφέ", "rt.r.frozen": "παγωμένα κανάλια", "rt.r.take": "λήψεις (takes)", "rt.r.midi": "νότες σε MIDI που επαναλαμβάνεται ή μοιράζεται", "rt.r.clip": "ρυθμίσεις clip που το REAPER κρατά αλλού", "rt.r.media": "clip με αρχείο έξω από τον φάκελο του έργου", "rt.r.tempo": "αλλαγές τέμπο", "rt.r.master": "η ένταση του master", "rt.r.inst": "όργανα", "rt.r.lyrics": "στίχοι σε MIDI που επαναλαμβάνεται, μοιράζεται ή έχει άλλα κείμενα (η Εξαγωγή MIDI τους πηγαίνει)", "rt.title": "Έργο του REAPER", "rt.other": "Το Studio σε άλλη συσκευή", "rt.ro": "Το έργο είναι ανοιχτό στο {who}, οπότε το Studio δεν γράφει σε αυτό.", "rt.roBtn": "Ανοιχτό στο REAPER · Ανάληψη", "rt.take": "Ανάληψη", "rt.askTake": "Το έργο είναι ανοιχτό στο {who}. Αν το αναλάβεις, το Studio γράφει σε αυτό, και όσες αλλαγές έγιναν εκεί χωρίς σώσιμο χάνονται όταν σώσει. Να το αναλάβεις;", "rt.taken": "Το {who} ανέλαβε το έργο: το Studio δεν γράφει πια σε αυτό.", "rt.checking": "Ελέγχω αν το έργο είναι ανοιχτό στο REAPER… Δοκίμασε ξανά σε λίγο.", "rt.free": "Το έργο έκλεισε αλλού: το Studio μπορεί να γράψει ξανά σε αυτό.", "rt.conflict": "Το {name} άλλαξε στο REAPER αφού το άνοιξε το Studio. Δεν σβήστηκε τίποτα: η δική σου εκδοχή σώθηκε δίπλα του ως «{copy}». Να ανοίξει η εκδοχή του REAPER στο Studio;", "rt.openReaper": "Άνοιγμα της εκδοχής του REAPER", "ac.rppInfo": "Μέγεθος του έργου του REAPER", "rt.size": "Το έργο του REAPER με τα αρχεία ήχου του: {n} σε {k} αρχεία. Τα μεγαλύτερα:", "rt.sizeMissing": "{n} αρχεία δεν είναι στον δίσκο του orOS.", "rt.space": "Ελεύθερα στο cloud σου: {free} από {total}.", "rt.noSpace": "Το cloud σου δεν λέει πόσος χώρος είναι ελεύθερος.", "rt.tooBig": "Το έργο ίσως δεν χωρά στον ελεύθερο χώρο του cloud σου: ελευθέρωσε χώρο εκεί ή μάζεψε λιγότερα αρχεία ήχου.",
      "aj.stems": "Διαχωρισμός για τον Claude", "aj.midi": "Ήχος σε MIDI για τον Claude", "aj.hint": "Ο Claude το ζήτησε μέσω του orOS Gate. Τα αρχεία πηγαίνουν στον φάκελο του Claude· το ανοιχτό τραγούδι σου δεν αλλάζει. Η Διακοπή το σταματά.", "aj.stop": "Διακοπή", "rc.sec": "Ηχογράφηση", "rc.cin": "Μέτρημα πριν την ηχογράφηση", "rc.cin0": "Όχι", "rc.cin1": "1 μέτρο", "rc.cin2": "2 μέτρα", "rc.punch": "Punch: ηχογράφηση μόνο μέσα στην επιλογή χρόνου", "rc.hint": "Μέτρημα: ο μετρονόμος μετρά τα μέτρα και μετά το τραγούδι παίζει και ηχογραφεί από τον κέρσορα· ό,τι παίξεις στο μέτρημα δεν κρατιέται. Punch: με επιλογή χρόνου στον χάρακα και την επανάληψη κλειστή, κρατιέται μόνο ό,τι είναι μέσα της και η ηχογράφηση σταματά στο τέλος της. Με την επανάληψη ανοιχτή, κάθε γύρος γίνεται take (ήχος και MIDI).", "rc.punchAt": "Punch: ηχογραφεί {a} – {b}", "rc.counting": "Μέτρημα, μετά ηχογράφηση", "rc.punchOn": "Punch ναι", "rc.punchOff": "Punch όχι", "ac.cin": "Μέτρημα: όχι, 1 ή 2 μέτρα", "ac.punch": "Punch ναι ή όχι", "sm.handle": "Δείκτης stretch: σύρε για μετακίνηση, διπλό κλικ για αφαίρεση", "sm.dropped": "Οι δείκτες stretch και οι καμπύλες αφαιρέθηκαν: δεν ισχύουν ανάποδα", "sm.none": "Διάλεξε ένα κλιπ ήχου κάτω από τον κέρσορα", "sm.added": "Προστέθηκε δείκτης stretch", "sm.cleared": "Οι δείκτες stretch καθαρίστηκαν", "sm.removed": "Ο δείκτης stretch αφαιρέθηκε", "sm.quant": "Στρέβλωση στο πλέγμα", "sm.quantDone": "{n} δείκτες stretch στο πλέγμα", "ac.smAdd": "Δείκτης stretch στον κέρσορα", "ac.smClear": "Καθάρισμα δεικτών stretch", "en.handle": "σύρε για μετακίνηση, διπλό κλικ για αφαίρεση", "en.showV": "Φαίνονται οι καμπύλες έντασης: Shift+κλικ σε ένα clip προσθέτει σημείο", "en.showP": "Φαίνονται οι καμπύλες τόνου: Shift+κλικ σε ένα clip προσθέτει σημείο", "en.hide": "Οι καμπύλες κρύφτηκαν", "en.removed": "Το σημείο της καμπύλης αφαιρέθηκε", "en.cleared": "Η καμπύλη καθαρίστηκε", "en.scrubOn": "Scrub ναι", "en.scrubOff": "Scrub όχι", "en.btn": "Καμπύλη", "en.btnV": "Καμπύλη: ένταση", "en.btnP": "Καμπύλη: τόνος", "en.scrub": "Scrub: σύρσιμο στον χάρακα παίζει τον ήχο κάτω από αυτόν (Shift+σύρσιμο ορίζει την επανάληψη· Alt+σύρσιμο κάνει πάντα scrub)", "ac.envVol": "Εμφάνιση των καμπυλών έντασης των clips", "ac.envPitch": "Εμφάνιση των καμπυλών τόνου των clips", "ac.envClear": "Καθάρισμα της καμπύλης που φαίνεται", "ac.scrub": "Scrub ναι ή όχι", "rq.title": "Ουρά εξαγωγών", "rq.hint": "Πρόσθεσε μια εξαγωγή ή stems στην ουρά από τα παράθυρά τους, με το διάστημα και τη μορφή που έχουν τώρα· το Εξαγωγή όλων τα φτιάχνει ένα ένα, τραγούδι προς τραγούδι, ενώ κάνεις κάτι άλλο. Οι μίξεις πάνε στα Αρχεία › Studio › Renders, τα stems στο Studio › Stems. Η ουρά μένει σε αυτή τη συσκευή.", "rq.none": "Η ουρά είναι άδεια.", "rq.add": "Στην ουρά εξαγωγών", "rq.added": "Μπήκε στην ουρά εξαγωγών ({n} εργασίες)", "rq.full": "Η ουρά εξαγωγών χωράει {n} εργασίες.", "rq.open": "Ουρά εξαγωγών ({n})…", "rq.remove": "Αφαίρεση", "rq.clear": "Άδειασμα ουράς", "rq.stop": "Σταμάτημα μετά από αυτή", "rq.go": "Εξαγωγή όλων", "rq.all": "όλο το τραγούδι", "rq.loop": "loop", "rq.region": "περιοχή {n}", "rq.stems": "{n} stems", "rq.failed": "απέτυχε (ίσως λείπουν ήχοι του)", "rq.busy": "Εργασία {i} από {n}: {name}", "rq.done": "{n} εργασίες έγιναν.", "rq.doneBad": "{n} εργασίες έγιναν, {m} απέτυχαν και μένουν στην ουρά.", "rq.stopped": "Σταμάτησε μετά από {n} εργασίες.", "ac.renderQueue": "Ουρά εξαγωγών", "trm.props": "Ιδιότητες καναλιού…", "trm.custom": "Ακριβές χρώμα…", "trm.exact": "Ακριβές χρώμα", "trm.shades": "Αποχρώσεις του χρώματός του στα κανάλια μέσα", "trm.del": "Διαγραφή καναλιού", "trm.noKids": "Δεν υπάρχουν κανάλια μέσα σε αυτόν τον φάκελο.", "trm.shaded": "{n} κανάλια σε αποχρώσεις του χρώματος του φακέλου", "vw.btn": "Όψεις", "vw.title": "Όψεις", "vw.hint": "Μια όψη κρατά το ζουμ, το σημείο του τραγουδιού που φαίνεται, τα ανοιχτά πάνελ (πληκτρολόγιο, loops, μίκτη, εφέ) και την καμπύλη που φαίνεται, όπως τα screensets του REAPER. Αποθήκευσε έως πέντε και άνοιξε μία με ένα κλικ ή ένα πλήκτρο ενέργειας (Ενέργειες › Όψη 1 έως 5). Οι όψεις μένουν σε αυτή τη συσκευή.", "vw.save": "Αποθήκευση εδώ", "vw.open": "Άνοιγμα", "vw.slot": "Όψη {n}", "vw.name": "Όνομα της όψης {n}", "vw.saved": "Η όψη {n} αποθηκεύτηκε", "vw.empty": "Η όψη {n} είναι άδεια: αποθήκευσε πρώτα μία.", "vw.opened": "Άνοιξε: {name}", "ac.views": "Όψεις", "ac.view1": "Άνοιγμα όψης 1", "ac.view2": "Άνοιγμα όψης 2", "ac.view3": "Άνοιγμα όψης 3", "ac.view4": "Άνοιγμα όψης 4", "ac.view5": "Άνοιγμα όψης 5", "ac.viewSave1": "Αποθήκευση όψης 1", "ac.viewSave2": "Αποθήκευση όψης 2", "ac.viewSave3": "Αποθήκευση όψης 3", "ac.viewSave4": "Αποθήκευση όψης 4", "ac.viewSave5": "Αποθήκευση όψης 5", "ac.tMenu": "Μενού καναλιού", "spx.btn": "Φασματική επεξεργασία…", "spx.title": "Φασματική επεξεργασία", "spx.hint": "Ο ήχος του clip ως εικόνα: ο χρόνος οριζόντια, ο τόνος κάθετα (τα μπάσα κάτω). Σύρε ένα ορθογώνιο γύρω από έναν ήχο (βήχα, τρίξιμο, βουητό, μια νότα πολύ δυνατή), διάλεξε κέρδος και Εφαρμογή: μόνο εκείνο το κομμάτι χαμηλώνει ή δυναμώνει, με μαλακές άκρες. Όπως οι φασματικές επεξεργασίες του REAPER.", "spx.cv": "Το φάσμα του clip· σύρε για επιλογή ή χρησιμοποίησε τα βελάκια για μια ζώνη συχνοτήτων σε όλο το clip", "spx.gain": "Κέρδος για την επιλογή", "spx.add": "Εφαρμογή στην επιλογή", "spx.busy": "Επεξεργασία…", "spx.how": "Σύρε ένα ορθογώνιο πάνω στην εικόνα.", "spx.band": "Ζώνη {lo} έως {hi} Hz", "spx.zero": "Διάλεξε κέρδος διαφορετικό από 0 dB.", "spx.full": "Ένα clip χωράει {n} φασματικές επεξεργασίες.", "spx.small": "Η επιλογή είναι πολύ μικρή.", "spx.done": "Η φασματική επεξεργασία εφαρμόστηκε", "spx.item": "{a}–{b}, {lo}–{hi} Hz, {g} dB", "spx.none": "Δεν υπάρχουν φασματικές επεξεργασίες σε αυτό το clip.", "ac.spectral": "Φασματική επεξεργασία",
      "ed.rip": "Μετακίνηση των επόμενων (ripple)", "ed.ripOff": "Όχι", "ed.ripTrack": "Σε αυτό το κανάλι", "ed.ripAll": "Σε όλα τα κανάλια",
      "ed.keys": "Πλήκτρα: S κόψιμο (Shift+S στα άκρα του χρονικού διαστήματος), G ομάδα, U διάλυση ομάδας, F σβήσιμο αρχής ως τον δείκτη, Shift+F σβήσιμο τέλους από τον δείκτη, N κούμπωμα ναι ή όχι, βέλη μικρή μετακίνηση, Ctrl+κλικ προσθέτει clip, Ctrl+σύρσιμο αντιγράφει, Alt+σύρσιμο μετακινεί τον ήχο μέσα στο clip, Delete χωρίς clip σβήνει το χρονικό διάστημα, Ctrl+M η κονσόλα μίξης, ? όλες οι ενέργειες και τα πλήκτρα τους (μπορείς να τα αλλάξεις).",
      "it.rate": "Ταχύτητα", "it.pp": "Να μένει ο τόνος", "it.st": "Τόνος (ημιτόνια)", "it.lp": "Επανάληψη του αρχείου", "it.rv": "Ανάποδα", "it.fm": "Να μένει η χροιά (φωνές)", "it.ft": "Ακολουθεί το tempo",
      "tu.btn": "Κούρδισμα…", "tu.title": "Κούρδισμα: {name}", "tu.zin": "Μεγέθυνση", "tu.zout": "Σμίκρυνση", "tu.hear": "Ακρόαση στο σύρσιμο", "tu.play": "Αναπαραγωγή", "tu.stop": "Στοπ", "tu.snap": "Στην κλίμακα", "tu.reset": "Επαναφορά", "tu.drift": "Ολίσθηση", "tu.vib": "Βιμπράτο", "tu.apply": "Εφαρμογή", "tu.grid": "Οι νότες του clip: τα βελάκια τις διαλέγουν και τις μετακινούν", "tu.how": "Σύρε μια νότα πάνω ή κάτω (πάει ανά ημιτόνιο· με το Alt ανά cent). Τα βελάκια αριστερά και δεξιά διαλέγουν νότα, πάνω και κάτω τη μετακινούν ένα ημιτόνιο (Shift: 10 cents), το S τη φέρνει στην κλίμακα, το 0 την επαναφέρει. Η Ολίσθηση τραβά το πλανάρισμα της νότας προς τον τόνο της· το Βιμπράτο κάνει το κυμάτισμά της μικρότερο ή μεγαλύτερο. Η Εφαρμογή φτιάχνει νέο αρχείο: το αρχικό μένει, και το Κούρδισμα το ξανανοίγει αργότερα.", "tu.reading": "Ακούω τις νότες…", "tu.none": "Δεν βρέθηκαν νότες σε αυτό το clip. Το Κούρδισμα δουλεύει σε μία φωνή ή ένα όργανο που παίζει μία νότα τη φορά.", "tu.fail": "Δεν έγινε. Δοκίμασε ξανά.", "tu.making": "Φτιάχνω τον κουρδισμένο ήχο…", "tu.done": "Το clip παίζει τον κουρδισμένο ήχο. Η Αναίρεση φέρνει πίσω τον αρχικό.", "tu.noSound": "Ο ήχος του clip δεν είναι ακόμη εδώ.", "tu.count": "{n} νότες. Πάτησε μία ή χρησιμοποίησε τα βελάκια.", "tu.selN": "{n} νότες επιλεγμένες", "tu.sel1": "Νότα {i} από {n}: {from} → {to}", "tu.keyIs": "Κλίμακα: {key}", "tu.noKey": "Δεν έχει οριστεί τονικότητα (το «Στην κλίμακα» πάει στο πλησιέστερο ημιτόνιο)", "tu.suffix": "(κουρδισμένο)", "tu.keyBtn": "Τονικότητα", "tu.keyTitle": "Τονικότητα", "tu.keyNote": "Τονική", "tu.keyScale": "Κλίμακα", "tu.noKeyShort": "Καμία", "tu.keyHint": "Η τονικότητα του τραγουδιού: το Pitch Correction και ο Harmonizer την ακολουθούν, και το Κούρδισμα πάει σε αυτή.", "tu.detect": "Βρες την τονικότητα", "tu.finding": "Ακούω το τραγούδι…", "tu.found": "Το τραγούδι είναι σε {key}.", "tu.foundWeak": "Μάλλον {key}, αλλά όχι καθαρά. Έλεγξέ το με το αυτί.", "tu.noFound": "Δεν ακούστηκε τονικότητα.", "tu.short": "Το τραγούδι είναι πολύ μικρό για να βρεθεί η τονικότητά του.", "tu.tuner": "Κουρδιστήρι", "tu.listen": "Άκου", "tu.input": "Την είσοδο (μικρόφωνο ή κάρτα ήχου)", "tu.a4": "Αναφορά Λα4 (Hz)", "tu.inputHint": "Παίξε ή τραγούδησε μία νότα.", "tu.trackHint": "Το κανάλι ακούγεται όσο παίζει το τραγούδι.", "tu.pc": "Διόρθωση τόνου", "tu.pcAudio": "Η διόρθωση τόνου είναι για φωνές και κανάλια ήχου.", "tu.pcNoKey": "Όρισε την τονικότητα του τραγουδιού (το κουμπί Τονικότητα) και το Pitch Correction την ακολουθεί.",
      "sb.title": "Αντίγραφα ασφαλείας", "sb.hint": "Όσο δουλεύεις, το Studio κρατά ένα αντίγραφο του τραγουδιού κάθε 5 λεπτά στον δίσκο του orOS (Studio/backups), τα 20 πιο πρόσφατα. Τα αρχεία ήχου μένουν εκεί που είναι. Η Επαναφορά φέρνει το τραγούδι όπως ήταν τότε· η Αναίρεση το γυρνά πίσω.", "sb.open": "Αντίγραφα αυτού του τραγουδιού…", "sb.none": "Δεν υπάρχουν ακόμη αντίγραφα αυτού του τραγουδιού.", "sb.now": "Αντίγραφο τώρα", "sb.restore": "Επαναφορά", "sb.restored": "Το τραγούδι είναι όπως ήταν τότε.", "sb.saved": "Το αντίγραφο έγινε.", "sb.bad": "Αυτό το αντίγραφο δεν διαβάστηκε.",
      "tc.btn": "Αλλαγές", "tc.title": "Αλλαγές τέμπο και περιοχές", "tc.sec": "Αλλαγές τέμπο", "tc.start": "Αρχή", "tc.row": "Μέτρο {n} · {t}", "tc.add": "Πρόσθεσε αλλαγή στη θέση αναπαραγωγής", "tc.rm": "Αφαίρεσε αυτή την αλλαγή τέμπο", "tc.at": "{t}: {bpm} BPM, {sig}/4", "tc.hint": "Μια αλλαγή ξεκινά στο μέτρο όπου βρίσκεται η θέση αναπαραγωγής. Ο χάρακας, το πλέγμα, το Snap, ο μετρονόμος και η μέτρηση των μέτρων ακολουθούν κάθε αλλαγή· το MIDI και τα clips που ακολουθούν το τέμπο κρατούν το πρώτο τέμπο του τραγουδιού.", "tc.dup": "Υπάρχει ήδη αλλαγή σε αυτό το μέτρο. Πήγαινε τη θέση αναπαραγωγής σε άλλο μέτρο.", "tc.max": "Το πολύ {n}.",
      "bl.live": "Παίζει ζωντανά μέσω του orOS Bridge: ό,τι αλλάζεις στο παράθυρό του ακούγεται περίπου ένα τρίτο του δευτερολέπτου αργότερα. Η Εξαγωγή το περνά με τον ίδιο τρόπο.", "bl.hint": "Παίζει ζωντανά μέσω του orOS Bridge σε αυτόν τον υπολογιστή όσο παίζει το τραγούδι και στην Εξαγωγή. Χωρίς το bridge παραλείπεται και παίζει η υπόλοιπη αλυσίδα.", "bl.second": "Μόνο το πρώτο plugin αυτού του υπολογιστή σε μια αλυσίδα παίζει ζωντανά· αυτό παραλείπεται.", "bl.added": "Το {name} μπήκε στα εφέ του καναλιού και παίζει ζωντανά μέσω του orOS Bridge.", "bl.frozen": "Αυτό είναι παγωμένο κανάλι: πρόσθεσε το plugin στο κανάλι από το οποίο πάγωσε.", "bl.instAudio": "Ένα plugin οργάνου παίζει τις νότες ενός καναλιού οργάνου.", "bl.failed": "Το {name} σταμάτησε να απαντά. Το τραγούδι συνεχίζει χωρίς αυτό· πάτα ξανά Αναπαραγωγή για να ξαναδοκιμάσεις.", "bl.pair": "Σύνδεσε πρώτα το orOS Bridge (⋮ ενός καναλιού › Plugin σε αυτόν τον υπολογιστή): ως τότε το {name} παραλείπεται.", "bl.off": "Το orOS Bridge δεν τρέχει σε αυτόν τον υπολογιστή: το {name} παραλείπεται.", "bl.offExport": "Το orOS Bridge δεν τρέχει: η εξαγωγή παραλείπει τα plugins αυτού του υπολογιστή.", "bl.failExport": "Ένα plugin αυτού του υπολογιστή δεν μπόρεσε να αποδώσει ήχο ({name}): η εξαγωγή συνεχίζει χωρίς αυτό.", "bl.preparing": "Ετοιμάζονται τα plugins αυτού του υπολογιστή…", "br.live": "Πρόσθεσε στα εφέ (ζωντανά)", "fx.brCat": "orOS Bridge", "fx.brWin": "Παράθυρο",
      "tl.show": "Λωρίδες λήψεων ({n})", "tl.n": "Λήψη {n}", "tl.useAll": "Όλη η λήψη {n}", "tl.del": "Διαγραφή λήψης {n}", "tl.lane": "Λήψη {n} του {name}: σύρε πάνω της για να μπει εκείνο το κομμάτι, πάτησε ένα clip για να μπει όλο", "tl.clip": "Λήψη {a} – {b}: το Enter τη βάζει", "tl.comped": "Η λήψη {n} παίζει από {a} έως {b}", "tl.deleted": "Η λήψη διαγράφηκε", "tl.rounds": "{n} λήψεις στο {name}: παίζει η τελευταία, οι άλλες περιμένουν στις λωρίδες λήψεων", "tl.full": "Ένα κανάλι χωρά {n} λωρίδες λήψεων: οι πρώτοι γύροι έμειναν έξω",
      "sf.import": "Εισαγωγή SoundFont (.sf2)", "sf.title": "Εισαγωγή SoundFont", "sf.preset": "Όργανο", "sf.go": "Εισαγωγή", "sf.kit": "Κιτ", "sf.bank": "τράπεζα {n}", "sf.count": "{n} όργανα", "sf.notSf2": "Αυτό δεν είναι αρχείο SoundFont (.sf2)", "smk.btn": "Φτιάξε όργανο", "smk.none": "Διάλεξε ένα ή περισσότερα clips ήχου που ο ήχος τους είναι εδώ", "smk.one": "sampler", "smk.kit": "κιτ", "smk.busy": "Φτιάχνεται το όργανο…", "smk.doneOne": "Το {name} παίζει σε νέο κανάλι, σε όλα τα πλήκτρα από το {note}", "smk.doneKit": "Το {name} παίζει σε νέο κανάλι: {n} ήχοι στα πλήκτρα από το C2 και πάνω",
      "rg.sec": "Περιοχές", "rg.add": "Πρόσθεσε το εύρος του loop ως περιοχή", "rg.none": "Δεν υπάρχουν ακόμη περιοχές. Σύρε ένα εύρος loop στον χάρακα και πρόσθεσέ το εδώ (χωρίς αυτό, τα τέσσερα μέτρα από τη θέση αναπαραγωγής).", "rg.name": "Όνομα περιοχής", "rg.def": "Περιοχή {n}", "rg.loop": "Loop", "rg.export": "Εξαγωγή…", "rg.rm": "Αφαίρεσε αυτή την περιοχή", "rg.dup": "Αυτή η περιοχή υπάρχει ήδη.",
      "tx.btn": "Transients…", "tx.title": "Transients (χτυπήματα)", "tx.sens": "Ευαισθησία", "tx.qSec": "Quantize των χτυπημάτων", "tx.grid": "Πλέγμα", "tx.strength": "Δύναμη",
      "tx.dSec": "Χτυπήματα σε MIDI τύμπανα", "tx.note": "Τύμπανο", "tx.vel": "Η δύναμη ακολουθεί κάθε χτύπημα", "tx.split": "Κόψιμο στα χτυπήματα", "tx.quant": "Κόψιμο και quantize",
      "tx.midi": "Χτυπήματα σε MIDI τύμπανα", "tx.none": "Διάλεξε ένα clip ήχου που έχει φορτώσει.", "tx.found": "{n} χτυπήματα σε {c} clip. Φαίνονται ως γραμμές πάνω στα clips.",
      "tx.noHits": "Δεν βρέθηκαν χτυπήματα: δοκίμασε μεγαλύτερη ευαισθησία.", "tx.splitDone": "Κόπηκε σε {n} χτυπήματα.", "tx.quantDone": "Κόπηκε σε {n} χτυπήματα και μπήκαν στο πλέγμα.",
      "tx.midiDone": "{n} νότες τυμπάνων στο «{name}».", "tx.midiTrack": "τύμπανα", "tx.loadFail": "Τα transients δεν φόρτωσαν. Έλεγξε τη σύνδεση και ξαναδοκίμασε.",
      "tx.d.kick": "Kick", "tx.d.snare": "Ταμπούρο", "tx.d.rim": "Rim", "tx.d.clap": "Παλαμάκι", "tx.d.hat": "Κλειστό hi-hat", "tx.d.ohat": "Ανοιχτό hi-hat",
      "tx.d.tom1": "Χαμηλό tom", "tx.d.tom2": "Μεσαίο tom", "tx.d.tom3": "Ψηλό tom", "tx.d.crash": "Crash", "tx.d.ride": "Ride",
      "rf.ab": "A/B αναφορά", "rf.abHint": "Άκου την αναφορά στη θέση της μίξης, στον ίδιο χρόνο και στην ίδια ένταση", "rf.hint": "Μένει με αυτό το τραγούδι. Όσο παίζει, το A/B στη γραμμή αναπαραγωγής αλλάζει ανάμεσα στη μίξη σου και στην αναφορά, στον ίδιο χρόνο και στην ένταση του τραγουδιού· δεν μπαίνει ποτέ σε εξαγωγή.", "rf.offset": "Το δευτερόλεπτο της αναφοράς στην αρχή του τραγουδιού", "rf.saved": "Η αναφορά μένει με αυτό το τραγούδι: το A/B είναι στη γραμμή αναπαραγωγής.", "rf.loadFail": "Η αναφορά δεν φόρτωσε.", "rf.mix": "Τώρα η μίξη σου.", "rf.heard": "Τώρα η αναφορά «{name}», {n} dB για να ταιριάξει με το τραγούδι σου.", "rf.noMatch": "Τώρα η αναφορά στη δική της στάθμη: παίξε ή μέτρησε το τραγούδι για να ταιριάξει η ένταση.", "rf.tb": "Τονική ισορροπία σε σχέση με την αναφορά", "rf.tbLine": "Η μίξη σου σε σχέση με την αναφορά: μπάσα {lo} dB, μεσαία {mid} dB, πρίμα {hi} dB.",
      "cp.btn": "Σύνθεση μέρους…", "cp.title": "Σύνθεση μέρους", "cp.hint": "Νέο κανάλι οργάνου με ένα μέρος που ακολουθεί το τραγούδι: την τονικότητά του, τις συγχορδίες που παίζουν τα άλλα κανάλια οργάνων και, για μπάσο, το μπάσο τύμπανο. Αλλάζει όπως όλες οι νότες.", "cp.role": "Μέρος", "cp.role.bass": "Μπάσο", "cp.role.chords": "Συγχορδίες", "cp.role.arp": "Αρπέζ", "cp.role.melody": "Μελωδία", "cp.role.drums": "Ντραμς",
      "cp.style": "Ύφος", "cp.st.groove": "Με το μπάσο τύμπανο", "cp.st.root": "Θεμέλια", "cp.st.walk": "Walking", "cp.st.pad": "Κρατημένες", "cp.st.stabs": "Κοφτές", "cp.st.rhythm": "Ρυθμικές", "cp.st.up": "Ανεβαίνει", "cp.st.updown": "Πάνω-κάτω", "cp.st.down": "Κατεβαίνει", "cp.st.steps": "Βηματικά", "cp.st.leaps": "Με άλματα", "cp.st.rock": "Ροκ", "cp.st.four": "Τέσσερα στο πάτωμα", "cp.st.half": "Μισός χρόνος",
      "cp.from": "Από το μέτρο", "cp.to": "έως το μέτρο", "cp.dens": "Πυκνότητα", "cp.reg": "Περιοχή", "cp.reg.auto": "Η συνηθισμένη", "cp.reg.low": "Χαμηλά", "cp.reg.mid": "Στη μέση", "cp.reg.high": "Ψηλά", "cp.go": "Σύνθεση", "cp.again": "Άλλη εκδοχή",
      "cp.done": "Γράφτηκε στο {name}, μέτρα {a}-{b}.", "cp.song": "Ακολουθεί τις συγχορδίες που παίζουν τα άλλα κανάλια.", "cp.key": "Κανένα άλλο κανάλι δεν παίζει συγχορδίες εκεί: ακολουθεί την τονικότητα, {key}.", "cp.c": "Δεν υπάρχει τονικότητα ούτε συγχορδίες εκεί: είναι σε Ντο μείζονα (όρισε την τονικότητα του τραγουδιού με το κουμπί Τονικότητα).", "cp.noBars": "Αυτά τα μέτρα δεν υπάρχουν στο τραγούδι.", "cp.none": "Δεν υπήρχε τίποτα να γραφτεί σε αυτά τα μέτρα.", "cp.load": "Ο συνθέτης δεν φορτώθηκε. Δοκίμασε ξανά.",
      "sc.btn": "Παρτιτούρα…", "sc.title": "Παρτιτούρα: {name}", "sc.scope": "Εμφάνιση", "sc.one": "Αυτό το κανάλι", "sc.all": "Όλα τα κανάλια οργάνων", "sc.chords": "Σύμβολα συγχορδιών", "sc.save": "Αποθήκευση ως MusicXML", "sc.hint": "Οι νότες στρογγυλεύονται σε δέκατα έκτα και τρίηχα για την παρτιτούρα· το τραγούδι δεν αλλάζει. Τα κανάλια ντραμς δεν εμφανίζονται ακόμη. Το MusicXML ανοίγει στο MuseScore, το Finale, το Sibelius και το Dorico, και η Εισαγωγή το φέρνει πίσω ως νότες.", "sc.load": "Η παρτιτούρα δεν φορτώθηκε. Δοκίμασε ξανά.", "sc.none": "Δεν υπάρχουν νότες να εμφανιστούν.", "sc.busy": "Σχεδιάζεται η παρτιτούρα…", "sc.sum": "{bars} μέτρα, {n} νότες", "mi.badScore": "Το {name} δεν είναι παρτιτούρα MusicXML που διαβάζει το Studio.",
      "mc.op.compose": "Σύνθεση μέρους", "th.btn": "Έλεγχος παρτιτούρας…", "th.title": "Έλεγχος παρτιτούρας: {name}", "th.again": "Έλεγχος ξανά", "th.none": "Τίποτα για συζήτηση σε αυτό το μέρος.", "th.load": "Ο έλεγχος παρτιτούρας δεν φορτώθηκε. Δοκίμασε ξανά.", "th.noMidi": "Αυτό το κανάλι δεν έχει νότες για έλεγχο.", "th.hint": "Κάθε γραμμή είναι ερώτηση για τα αυτιά σου, όχι κανόνας. Διάλεξε μια γραμμή για να πας στο μέτρο της.", "th.count": "{n} σημεία να δεις.", "th.count1": "1 σημείο να δεις.", "tu.dromos": "Δρόμος", "tu.noDromos": "Κανένας", "tu.findDromos": "Βρες τον δρόμο", "tu.dromosFound": "Οι νότες ταιριάζουν στο {d} στο {k} ({pct} %).", "tu.noDromosFound": "Δεν υπάρχουν νότες οργάνων για να βρεθεί ο δρόμος.", "tu.dromosHint": "Με δρόμο, ο έλεγχος παρτιτούρας δείχνει τις νότες έξω από αυτόν ως πληροφορία.", "dr.major": "ματζόρε", "dr.minor": "φυσικό μινόρε", "dr.niaventi": "νιαβέντ (αρμονικό μινόρε)", "dr.rast": "ραστ", "dr.usak": "ουσάκ / κιουρντί", "dr.hijaz": "χιτζάζ", "dr.hijazkiar": "χιτζαζκιάρ", "dr.sabah": "σαμπάχ", "dr.pireotikos": "πειραιώτικο", "dr.nikriz": "νικρίζ", "mc.op.review": "Έλεγχος παρτιτούρας", "ly.btn": "Στίχοι…", "ly.title": "Στίχοι: {name}", "ly.label": "Στίχοι, μια γραμμή για κάθε τραγουδιστή γραμμή", "ly.hint": "Μία συλλαβή για κάθε νότα, με τη σειρά του χρόνου. Οι ελληνικές λέξεις χωρίζονται μόνες τους σε συλλαβές (το καρ-διά και το μια τραγουδιούνται με συνίζηση)· μια παύλα χωρίζει όπου θέλεις (δι-ά). Σε άλλες γλώσσες βάλε παύλες ανάμεσα στις συλλαβές (beau-ti-ful). Ένα _ κρατά τη συλλαβή σε μία ακόμη νότα. Ο Έλεγχος προσωδίας δείχνει τονισμένες συλλαβές που πέφτουν σε πιο αδύναμο χρόνο.", "ly.sum": "{s} συλλαβές για {n} νότες", "ly.check": "Έλεγχος προσωδίας", "ly.save": "Αποθήκευση", "ly.saved": "Οι στίχοι αποθηκεύτηκαν", "ly.cleared": "Οι στίχοι αφαιρέθηκαν", "mc.a.lyrics": "στίχοι (- τους σβήνει)", "mc.a.feel": "αίσθηση (ανθρώπινο παίξιμο)", "mc.v.tight": "σφιχτό", "mc.v.medium": "μέτριο", "mc.v.loose": "χαλαρό", "mc.v.lofi": "lo-fi", "mc.v.laiko": "λαϊκό", "mc.a.dromos": "δρόμος", "mc.a.tonic": "στο (C, F#, Bb…)", "mc.a.all": "ευρήματα (on = όλα)", "mc.v.major": "ματζόρε", "mc.v.minor": "φυσικό μινόρε", "mc.v.niaventi": "νιαβέντ", "mc.v.rast": "ραστ", "mc.v.usak": "ουσάκ / κιουρντί", "mc.v.hijaz": "χιτζάζ", "mc.v.hijazkiar": "χιτζαζκιάρ", "mc.v.sabah": "σαμπάχ", "mc.v.pireotikos": "πειραιώτικο", "mc.v.nikriz": "νικρίζ", "mc.op.part": "Γράψιμο μέρους", "mc.a.role": "μέρος", "mc.a.style": "ύφος", "mc.a.density": "πυκνότητα 1-5", "mc.a.register": "περιοχή", "mc.a.seed": "εκδοχή", "mc.a.notes": "νότες (τονικό ύψος:χτύπος:διάρκεια)", "mc.v.bass": "μπάσο", "mc.v.chords": "συγχορδίες", "mc.v.arp": "αρπέζ", "mc.v.melody": "μελωδία", "mc.v.drums": "ντραμς", "mc.v.low": "χαμηλά", "mc.v.mid": "στη μέση", "mc.v.high": "ψηλά",
      "sa.btn": "Φτιάξε εγγενές όργανο…", "sa.what": "Τι θα δειγματοληφθεί", "sa.what.cur": "Ο ήχος που ρυθμίστηκε στο παράθυρό του", "sa.what.all": "Όλα τα presets του plugin", "sa.group": "Presets", "sa.allN": "Όλα ({n})", "sa.noGroup": "Χωρίς ομάδα", "sa.finding": "Ζητώ από το plugin τα presets του…", "sa.none": "Το {name} δεν δείχνει presets σε άλλα προγράμματα. Διάλεξε κάθε ήχο στο παράθυρό του και δειγματολήψέ τον χωριστά.", "sa.oldBridge": "Για όλα τα presets χρειάζεται orOS Bridge 0.13.0 ή νεότερο. Ενημέρωσε το bridge σε αυτόν τον υπολογιστή και δοκίμασε ξανά.", "sa.estAll": "{p} presets, {n} νότες το καθένα: το πολύ {time}, περίπου {size} στον δίσκο σου. Κάθε preset γίνεται δικό του όργανο.", "sa.hours": "περίπου {n} ώρες", "sa.mins": "περίπου {n} λεπτά", "sa.gb": "{n} GB", "sa.mb": "{n} MB", "sa.cont": "Συνέχεια ({k} από {n} έτοιμα)", "sa.presetAt": "Preset {k} από {n}: {name}", "sa.noteAt": "(νότα {k} από {n})", "sa.allDone": "Έγιναν {n} όργανα από το {name}· είναι στα όργανά σου.", "sa.left": "{n} presets δεν έβγαλαν ήχο ή δεν φορτώθηκαν και παραλείφθηκαν.", "sa.paused": "Σταμάτησε: {k} από {n} presets είναι έτοιμα. Η Συνέχεια ξεκινά από το επόμενο, και αφού κλείσεις το Studio.", "sa.title": "Φτιάξε εγγενές όργανο", "sa.hint": "Το orOS Bridge παίζει το {name} νότα νότα, με τον ήχο που ρύθμισες στο παράθυρό του, και το Studio κρατά κάθε νότα ως sample ενός νέου οργάνου στον δίσκο του orOS σου. Μετά παίζει εδώ χωρίς bridge και χωρίς καθυστέρηση. Τα samples είναι δικά σου, για δική σου χρήση σύμφωνα με την άδεια του plugin: το orOS δεν τα μοιράζεται ποτέ.", "sa.name": "Όνομα", "sa.lo": "Χαμηλότερη νότα", "sa.hi": "Ψηλότερη νότα", "sa.step": "Μία νότα κάθε", "sa.step1": "ημιτόνιο", "sa.stepN": "{n} ημιτόνια", "sa.vel": "Επίπεδα έντασης", "sa.hold": "Διάρκεια νότας (δ)", "sa.tail": "Χρόνος σβησίματος (δ)", "sa.est": "{n} νότες, περίπου {min} λεπτά, περίπου {mb} MB στον δίσκο σου.", "sa.stop": "Διακοπή", "sa.go": "Δειγματοληψία", "sa.progress": "Δειγματοληψία νότας {k} από {n}…", "sa.saving": "Αποθήκευση του οργάνου…", "sa.done": "Το {name} είναι έτοιμο ({n} samples) και παίζει σε αυτό το κανάλι· η θέση του plugin είναι κλειστή. Η Αναίρεση φέρνει πίσω το plugin.", "sa.stopped": "Σταμάτησε. Δεν αποθηκεύτηκε τίποτα.", "sa.silent": "Το plugin δεν έβγαλε ήχο. Διάλεξε έναν ήχο στο παράθυρό του (Εφέ › Παράθυρο) και δοκίμασε ξανά.", "sa.fail": "Η δειγματοληψία δεν πέτυχε. Δοκίμασε ξανά.",
      "tp.saveTrack": "Αποθήκευση ως πρότυπο καναλιού…", "tp.saveProject": "Αποθήκευση ως πρότυπο project…", "tp.name": "Όνομα προτύπου", "tp.fromTrack": "Από πρότυπο",
      "tp.fromProject": "Νέο από πρότυπο:", "demo.label": "Demo τραγούδια:", "demo.trap": "Trap", "demo.laiko": "Λαϊκό", "demo.ambient": "Ambient", "demo.title": "Demo · {n}", "demo.credit": "Μουσική φτιαγμένη στο orOS Studio με NULL JSFX (Music made in orOS Studio with NULL JSFX). Τα τραγούδια έχουν άδεια CC BY-NC-SA 4.0 (αναφορά, μη εμπορική χρήση, ίδια άδεια), όχι MIT: άλλαξέ τα και μοιράσου τα ελεύθερα, αλλά όχι για χρήματα.", "demo.fail": "Το demo τραγούδι δεν φορτώθηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.", "tp.saved": "Το πρότυπο «{n}» αποθηκεύτηκε.", "tp.added": "Προστέθηκαν τα κανάλια του «{n}».", "tp.made": "Νέο project από το «{n}».",
      "tp.tooBig": "Είναι πολύ μεγάλο για πρότυπο.", "tp.max": "Το πολύ {n} πρότυπα και μακροεντολές.", "tp.deleted": "Το «{n}» διαγράφηκε.", "tp.tracks": "Πρότυπα καναλιών",
      "tp.projects": "Πρότυπα project", "tp.none": "Κανένα ακόμη.", "tp.sec": "Πρότυπα",
      "tp.hint": "Ένα πρότυπο κρατά κανάλια με τα εφέ, τις αποστολές, τους φακέλους και τα όργανά τους, χωρίς τη μουσική.", "mc.btn": "Μακροεντολές", "mc.title": "Μακροεντολές και πρότυπα",
      "mc.hint": "Μια μακροεντολή είναι μια σειρά εντολών που εκτελείται ως ένα βήμα: μία Αναίρεση τα παίρνει όλα πίσω.", "mc.new": "Νέα μακροεντολή", "mc.run": "Εκτέλεση",
      "mc.edit": "Επεξεργασία", "mc.del": "Διαγραφή", "mc.rename": "Μετονομασία", "mc.none": "Καμία μακροεντολή ακόμη.", "mc.done": "Το «{n}» εκτελέστηκε: {k} αλλαγές.",
      "mc.nothing": "Το «{n}» δεν άλλαξε τίποτα.", "mc.name": "Όνομα", "mc.steps": "Βήματα", "mc.add": "Προσθήκη βήματος", "mc.op": "Εντολή", "mc.save": "Αποθήκευση", "mc.cancel": "Άκυρο",
      "mc.empty": "Πρόσθεσε τουλάχιστον ένα βήμα.", "mc.selHint": "@sel στα Κανάλια ή στα Clips: ό,τι είναι επιλεγμένο όταν εκτελείται η μακροεντολή.", "mc.keep": "—", "mc.up": "Πάνω",
      "mc.down": "Κάτω", "mc.remove": "Αφαίρεση", "mc.bad": "Αυτό το βήμα δεν είναι σωστό: {e}", "mc.load": "Η μακροεντολή δεν φόρτωσε.", "mc.defName": "Μακροεντολή {n}",
      "mc.notes": "Σημείωση: {n}", "mc.op.clip": "Clips", "mc.op.split": "Κόψιμο clips", "mc.op.notes": "Νότες MIDI", "mc.op.remove": "Διαγραφή clips", "mc.op.track": "Κανάλια",
      "mc.op.send": "Αποστολή", "mc.op.fx": "Εφέ", "mc.op.auto": "Αυτοματισμός", "mc.op.addtrack": "Προσθήκη καναλιού", "mc.op.deltrack": "Διαγραφή καναλιών", "mc.op.project": "Project",
      "mc.op.rename": "Μετονομασία του project", "mc.op.comp": "Comp από take", "mc.op.section": "Τμήμα (arranger)", "mc.a.ids": "clips (ids)", "mc.a.tracks": "κανάλια", "mc.a.what": "ποια",
      "mc.a.has": "το όνομα έχει", "mc.a.gain": "ενίσχυση dB", "mc.a.fi": "fade in δλ", "mc.a.fo": "fade out δλ", "mc.a.time": "στο δευτερόλεπτο", "mc.a.bar": "στο μέτρο",
      "mc.a.secs": "μήκος δλ", "mc.a.rate": "ταχύτητα", "mc.a.keeppitch": "ίδιο τονικό ύψος", "mc.a.semis": "ημιτόνια", "mc.a.loop": "επανάληψη", "mc.a.reverse": "ανάποδα", "mc.a.pan": "pan",
      "mc.a.formants": "ίδιοι formants", "mc.a.follow": "ακολουθεί το tempo", "mc.a.fis": "σχήμα fade in", "mc.a.fos": "σχήμα fade out", "mc.a.vel": "δύναμη (velocity)",
      "mc.a.vol": "ένταση dB", "mc.a.mute": "σίγαση", "mc.a.lock": "κλείδωμα", "mc.a.volenv": "καμπύλη έντασης", "mc.a.pitchenv": "καμπύλη τόνου", "mc.a.spectral": "φασματικές επεξεργασίες", "mc.a.solo": "solo", "mc.a.c": "χρώμα", "mc.a.title": "όνομα", "mc.a.after": "κάτω από το κανάλι", "mc.a.into": "μέσα στον φάκελο",
      "mc.a.folder": "φάκελος", "mc.a.phase": "αντιστροφή πολικότητας", "mc.a.width": "εύρος %", "mc.a.to": "προς το κανάλι", "mc.a.pre": "πριν τον fader", "mc.a.remove": "αφαίρεση",
      "mc.a.master": "master", "mc.a.add": "προσθήκη εφέ (id)", "mc.a.to_slot": "στη θέση", "mc.a.slot": "θέση", "mc.a.on": "ενεργό", "mc.a.wet": "wet %",
      "mc.a.params": "sliders (1=-6, 2=0.5)", "mc.a.sidechain": "κλειδί sidechain", "mc.a.keyfollow": "ακολουθεί το κλειδί (slider:βάθος)", "mc.a.parallel": "παράλληλα",
      "mc.a.lane": "γραμμή (vol, pan, fx:1:2)", "mc.a.points": "σημεία (δλ=τιμή, …)", "mc.a.clear": "καθάρισμα", "mc.a.inst": "όργανο", "mc.a.template": "πρότυπο καναλιού", "mc.a.bpm": "BPM",
      "mc.a.sig": "χτύποι στο μέτρο", "mc.a.bars": "μέτρα επανάληψης (5-8)", "mc.a.key": "κλίμακα (A minor)", "mc.a.take": "take", "mc.a.end": "έως το δευτερόλεπτο", "mc.a.region": "περιοχή",
      "mc.a.act": "ενέργεια", "mc.a.before": "πριν από την περιοχή (ή end)", "mc.v.on": "ναι", "mc.v.off": "όχι", "mc.v.audio": "ήχου", "mc.v.midi": "MIDI", "mc.v.duplicate": "διπλασιασμός",
      "mc.v.delete": "διαγραφή", "mc.v.move": "μετακίνηση", "mc.v.copy": "αντιγραφή", "mc.op.macro": "Άλλη μακροεντολή", "mc.a.name": "όνομα μακροεντολής", "mc.v.all": "όλα", "mc.nSteps": "{n} βήματα",
      "ar.dup": "Διπλασιασμός", "ar.del": "Διαγραφή μαζί με τη μουσική", "ar.moveTo": "Μετακίνηση σε…", "ar.before": "Πριν από «{n}»", "ar.end": "Στο τέλος",
      "ar.dupDone": "Το «{n}» διπλασιάστηκε σε όλα τα κανάλια.", "ar.delDone": "Το «{n}» διαγράφηκε και το τραγούδι έκλεισε το κενό.", "ar.moveDone": "Το «{n}» μετακινήθηκε μαζί με όλα τα κανάλια.",
      "ar.copyDone": "Το «{n}» αντιγράφηκε μαζί με όλα τα κανάλια.", "ar.dragHint": "σύρε για να μετακινήσεις το τμήμα με όλα τα κανάλια, Ctrl+σύρσιμο για αντιγραφή", "export.region": "Η περιοχή «{n}»: από {a} έως {b}.",
      "st.btn": "Stems…", "st.title": "Stems", "st.hint": "Κάθε επιλεγμένο κανάλι ή φάκελος σε δικό του αρχείο, όλα στο ίδιο μήκος, ώστε να ταιριάζουν από την ίδια αρχή. Με εφέ το καθένα παίζει μέσα από τους φακέλους του και το master, όπως στη μίξη· τα sends πάνε στα δικά τους stems.", "st.fxLbl": "Εφέ", "st.fx": "Με εφέ", "st.dry": "Χωρίς εφέ", "st.go": "Εξαγωγή των stems", "st.fmt": "WAV, {bits}-bit, {rate} kHz (όπως στην Εξαγωγή).", "st.busy": "Stem {i} από {n}…", "st.done": "{n} stems αποθηκεύτηκαν στα Αρχεία: {path}", "st.none": "Διάλεξε τουλάχιστον ένα κανάλι.", "st.long": "Τα stems γίνονται για τραγούδια έως μία ώρα.",
      "mx.title": "Κονσόλα μίξης", "mx.dock": "Κάτω από τα κανάλια", "mx.full": "Όλο το παράθυρο", "mx.out": "Παίζει προς", "mx.folder": "Φάκελος", "mx.folderL": "Φάκελος (άλλα κανάλια παίζουν μέσα του)",
      "mx.noMove": "Αυτό το εφέ δεν μπορεί να πάει εκεί (τα εφέ MIDI, το όργανο και τα εφέ ήχου κρατούν τη σειρά τους)",
      "mx.send": "Αποστολή", "mx.pre": "Πριν", "mx.post": "Μετά", "mx.preL": "Αποστολή πριν από το fader", "mx.sendDel": "Αφαίρεση της αποστολής", "mx.sendAdd": "Νέα αποστολή",
      "mx.width": "Εύρος", "mx.phase": "Αντιστροφή φάσης", "mx.clipReset": "Ψαλίδισμα: κλικ για μηδενισμό", "mx.on": "ναι", "mx.off": "όχι",
      "mx.noLoad": "Η κονσόλα μίξης δεν φόρτωσε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.",
      // STUDIO-DAW D3 + D4
      "pk.title": "Τσέπη", "pk.mic": "Μικρόφωνο Τσέπης", "pk.chords": "Συγχορδίες Τσέπης", "pk.bass": "Μπάσο Τσέπης", "pk.lead": "Μελωδία Τσέπης", "fxb.title": "Εφέ", "fxb.cats": "Είδη εφέ", "fxb.all": "Όλα", "fxb.fav": "Αγαπημένα", "fxb.rec": "Τελευταία",
      "fxb.favL": "Αγαπημένο", "fxb.addSel": "Στο επιλεγμένο κανάλι", "fxb.noTrack": "Διάλεξε πρώτα ένα κανάλι", "fxb.noFav": "Δεν έχεις ακόμα αγαπημένα: πάτησε το ☆ δίπλα σε ένα εφέ.",
      "fxb.hint": "Σύρε ένα εφέ σε κανάλι, σε clip, σε λωρίδα της κονσόλας ή στο master. Διπλό κλικ, Enter ή + το βάζουν στο επιλεγμένο κανάλι.",
      "fxb.added": "Το {fx} μπήκε στο {to}", "fxb.noMidiClip": "Τα clip MIDI δεν έχουν δικά τους εφέ· βάλ' το στο κανάλι", "fxb.midiOnly": "Τα εφέ MIDI μπαίνουν σε κανάλια οργάνων",
      "fx.mix": "Μίξη (εφέ)", "fx.ab": "Σύγκριση δύο ρυθμίσεων: A και B", "fx.abA": "A ⇄ B", "fx.abB": "B ⇄ A", "fx.latency": "Καθυστέρηση {n} ms",
      "fx.allOff": "Όλα εκτός", "fx.allOn": "Όλα εντός", "fx.copy": "Αντιγραφή αλυσίδας", "fx.paste": "Επικόλληση αλυσίδας", "fx.save": "Αποθήκευση αλυσίδας…", "fx.load": "Άνοιγμα αλυσίδας…",
      "fx.emptyChain": "Αυτή η αλυσίδα δεν έχει εφέ", "fx.copied": "Αντιγράφηκαν {n} εφέ", "fx.pasted": "Η αλυσίδα {name} μπήκε", "fx.chainFile": "Αλυσίδα εφέ orOS",
      "fx.badChain": "Αυτό δεν είναι αλυσίδα εφέ του orOS", "fx.lane": "Αυτοματισμός: {name}",
      "au.mode": "Τρόπος αυτοματισμού", "au.m.read": "Ανάγνωση", "au.m.touch": "Αφή", "au.m.latch": "Κράτημα", "au.m.write": "Εγγραφή",
      "au.thin": "Λιγότερα σημεία", "au.thinned": "Τα {a} σημεία έγιναν {b}", "au.selN": "Επιλεγμένα σημεία: {n}", "au.shape": "Γραμμή μετά το σημείο",
      "au.sh0": "ευθεία", "au.sh1": "σκαλοπάτι", "au.sh2": "αργή αρχή", "au.sh3": "αργό τέλος", "au.armed": "Μια λωρίδα για το {name} είναι κάτω από το κανάλι του",
      "btn.metro": "Κλικ", "btn.home": "Στην αρχή", "btn.play": "Αναπαραγωγή", "btn.pause": "Παύση", "btn.stop": "Σταμάτημα",
      "btn.rec": "Ηχογράφηση", "btn.recStop": "Τέλος ηχογράφησης", "btn.loop": "Loop",
      "btn.zoomIn": "Μεγέθυνση", "btn.zoomOut": "Σμίκρυνση",
      "btn.projects": "Έργα", "btn.undo": "Αναίρεση", "btn.redo": "Επανάληψη", "btn.import": "Εισαγωγή ήχου",
      "btn.exportOpen": "Εξαγωγή", "btn.more": "Ρυθμίσεις Studio", "btn.close": "Κλείσιμο",
      "btn.addTrack": "+ Κανάλι", "btn.split": "Κόψιμο", "btn.dupClip": "Αντίγραφο", "btn.delClip": "Διαγραφή",
      "btn.newProject": "Νέο έργο", "btn.cancel": "Άκυρο", "btn.ok": "OK", "btn.rename": "Μετονομασία",
      "btn.up": "Πάνω", "btn.down": "Κάτω", "btn.delTrack": "Διαγραφή καναλιού", "btn.export": "Εξαγωγή",
      "btn.devices": "Δείξε τα ονόματα των συσκευών", "btn.open": "Άνοιγμα", "btn.delProject": "Διαγραφή έργου",
      "track.mute": "Σίγαση", "track.solo": "Σόλο", "track.folder": "φάκελος", "track.arm": "Ηχογράφηση σε αυτό το κανάλι", "track.more": "Ρυθμίσεις καναλιού",
      "track.default": "Κανάλι {n}", "track.vol": "Ένταση",
      "empty.hint": "Κάνε εισαγωγή ήχου ή πρόσθεσε ένα κανάλι για να ξεκινήσεις.",
      "f.gain": "Gain", "f.fadeIn": "Fade in", "f.fadeOut": "Fade out", "f.name": "Όνομα",
      "f.vol": "Ένταση", "f.pan": "Pan", "sec.color": "Χρώμα",
      "pan.c": "Κέντρο", "pan.l": "{n} Α", "pan.r": "{n} Δ", "db": "{n} dB", "db.off": "Κλειστό", "sec": "{n} δ", "ms": "{n} ms",
      "proj.title": "Έργα", "proj.empty": "Κανένα έργο ακόμη.", "proj.desc": "{n} κανάλια · {t}",
      "name.project": "Όνομα του έργου", "name.track": "Όνομα του καναλιού",
      "export.title": "Εξαγωγή", "sec.bits": "Βάθος bit", "sec.rate": "Συχνότητα δειγματοληψίας",
      "mk.btn": "Σημάδια",
      "tr.btn": "Απομαγνητοφώνηση", "tr.hint": "Το Studio κάνει τον λόγο του επεισοδίου κείμενο σε αυτή τη συσκευή, με το ίδιο μοντέλο ομιλίας που χρησιμοποιεί το Montage· ο ήχος δεν φεύγει ποτέ από τη συσκευή. Έλεγξε και διόρθωσε το κείμενο και πάτα Αποθήκευση: το site και το feed παίρνουν την αποθηκευμένη απομαγνητοφώνηση (WebVTT), και οι εφαρμογές podcast μπορούν να τη δείχνουν.", "tr.text": "Κείμενο (μία γραμμή ανά φράση: [λεπτά:δευτερόλεπτα] λόγια)", "tr.make": "Δημιουργία απομαγνητοφώνησης", "tr.remake": "Νέα δημιουργία", "tr.del": "Διαγραφή απομαγνητοφώνησης", "tr.save": "Αποθήκευση", "tr.has": "Υπάρχει αποθηκευμένη απομαγνητοφώνηση.", "tr.none": "Δεν υπάρχει ακόμα απομαγνητοφώνηση.", "tr.reading": "Ανάγνωση…", "tr.loaded": "{n} γραμμές. Διόρθωσέ τες και πάτα Αποθήκευση.", "tr.replaceAsk": "Να γίνει νέα απομαγνητοφώνηση; Το κείμενο στο πλαίσιο αντικαθίσταται (η αποθηκευμένη μένει μέχρι να πατήσεις Αποθήκευση).", "tr.needAsk": "Το μοντέλο ομιλίας (περίπου {mb} MB) κατεβαίνει μία φορά και μένει σε αυτή τη συσκευή· μετά δουλεύει και χωρίς σύνδεση. Να κατέβει τώρα;", "tr.download": "Λήψη", "tr.noAsr": "Αυτός ο browser δεν μπορεί να τρέξει το μοντέλο ομιλίας.", "tr.decoding": "Ανάγνωση του αρχείου του επεισοδίου…", "tr.dl": "Λήψη του μοντέλου ομιλίας… {p}%", "tr.run": "Ακρόαση… {p}%", "tr.empty": "Δεν βρέθηκε ομιλία στο επεισόδιο.", "tr.made": "{n} γραμμές. Έλεγξε και διόρθωσέ τες και μετά πάτα Αποθήκευση.", "tr.stopped": "Σταμάτησε.", "tr.gone": "Το αρχείο του επεισοδίου δεν είναι σε αυτή τη συσκευή. Φτιάξ' το πρώτα ξανά εδώ.", "tr.net": "Το μοντέλο ομιλίας δεν κατέβηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.", "tr.fail": "Η απομαγνητοφώνηση δεν έγινε.", "tr.badText": "Δεν υπάρχει κάτι για αποθήκευση: κάθε γραμμή ξεκινά με χρόνο, όπως [1:05.5].", "tr.saved": "Αποθηκεύτηκε, {n} γραμμές. Μπαίνει στο επόμενο site ή στην επόμενη δημοσίευση.", "tr.saveFail": "Ο δίσκος του orOS δεν δέχτηκε την αλλαγή.", "tr.delAsk": "Να διαγραφεί η αποθηκευμένη απομαγνητοφώνηση; Το site κρατά την παλιά μέχρι να δημοσιεύσεις ξανά.", "tr.deleted": "Η απομαγνητοφώνηση διαγράφηκε.", "tr.dropAsk": "Κλείσιμο χωρίς αποθήκευση των αλλαγών στην απομαγνητοφώνηση;", "tr.drop": "Κλείσιμο χωρίς αποθήκευση",
      "mk.hint": "Τα σημάδια ονομάζουν σημεία στη γραμμή χρόνου. Σε επεισόδιο podcast γίνονται τα κεφάλαιά του. Πάτα M για να προσθέσεις ένα στον δείκτη.",
      "mk.none": "Δεν υπάρχουν σημάδια ακόμη.", "mk.add": "Προσθήκη στον δείκτη", "mk.default": "Κεφάλαιο {n}", "mk.added": "Σημάδι στο {time}",
      "mk.max": "Ένα έργο έχει έως {n} σημάδια", "mk.go": "Μετάβαση στο {time}", "mk.name": "Όνομα σημαδιού", "mk.here": "Στον δείκτη", "mk.del": "Διαγραφή",
      "mk.delName": "Διαγραφή του σημαδιού {name}", "pod.btn": "Δημοσίευση ως podcast",
      "host.line": "Η εκπομπή είναι σε άλλο host;", "host.btn": "Αρχείο για άλλο host", "host.hint": "Για εκπομπή που μένει εκεί που είναι (για παράδειγμα στο Spotify for Creators): ανέβασε εκεί το MP3 με το χέρι και επικόλλησε την περιγραφή. Το MP3 είναι το αρχείο του επεισοδίου με τα στοιχεία, το εξώφυλλο και τα κεφάλαιά του. Δεν φτιάχνεται feed ούτε site.", "host.mp3": "Αποθήκευση του MP3", "host.text": "Περιγραφή για επικόλληση (σημειώσεις, κεφάλαια, credits)", "host.copy": "Αντιγραφή της περιγραφής", "host.txt": "Αποθήκευση ως .txt", "host.chapters": "Κεφάλαια",
      "pod.intro.hint": "Φτιάξε μια εκπομπή, κάνε αυτό το έργο επεισόδιό της και κατέβασε έτοιμο site (feed, επεισόδια, κεφάλαια, εξώφυλλο) για να το ανεβάσεις σε GitHub Pages, Netlify, Cloudflare Pages ή δικό σου server. Οι εφαρμογές podcast ακολουθούν τη διεύθυνση του feed.",
      "pod.sec.show": "Εκπομπή", "pod.f.show": "Εκπομπή", "pod.newShow": "Νέα εκπομπή…", "pod.untitledShow": "Εκπομπή χωρίς τίτλο", "pod.f.title": "Τίτλος",
      "pod.f.author": "Δημιουργός", "pod.f.desc": "Περιγραφή", "pod.f.lang": "Γλώσσα", "pod.f.type": "Σειρά", "pod.type.episodic": "Πρώτα τα νεότερα",
      "pod.type.serial": "Με τη σειρά (σειρά επεισοδίων)", "pod.f.cat": "Κατηγορία", "pod.catNone": "Χωρίς κατηγορία",
      "pod.f.explicit": "Περιεχόμενο για ενήλικες", "pod.f.url": "Διεύθυνση του site",
      "pod.urlHint": "Εκεί που θα ανεβάσεις το site, για παράδειγμα https://onoma.github.io/ekpompi/. Πρέπει να ξεκινά με https. Το feed είναι αυτή η διεύθυνση και μετά feed.xml.",
      "pod.f.email": "Email ιδιοκτήτη (προαιρετικό, δημόσιο)",
      "pod.emailHint": "Το Apple Podcasts και άλλοι κατάλογοι το χρησιμοποιούν για να ελέγξουν ότι η εκπομπή είναι δική σου. Γράφεται στο feed, άρα μπορεί να το διαβάσει οποιοσδήποτε.",
      "pod.f.fund": "Σύνδεσμος υποστήριξης (προαιρετικό)", "pod.f.cover": "Εξώφυλλο", "pod.coverNone": "Δεν υπάρχει εξώφυλλο ακόμη.",
      "pod.coverPick": "Επιλογή εικόνας", "pod.coverAtelier": "Σχεδίασέ το στο Atelier",
      "pod.coverHint": "Τετράγωνη εικόνα τουλάχιστον 1400 × 1400 pixel. Το Studio την κόβει τετράγωνη, την κάνει το πολύ 3000 × 3000 και σβήνει τα κρυφά στοιχεία της φωτογραφίας (τόπο, κάμερα).",
      "pod.coverBusy": "Ετοιμάζεται το εξώφυλλο…",
      "pod.atelierHint": "Το Atelier ανοίγει σχέδιο 3000 × 3000. Αποθήκευσέ το ως εικόνα στα Αρχεία και διάλεξέ το εδώ.", "pod.save": "Αποθήκευση εκπομπής",
      "pod.del": "Διαγραφή εκπομπής", "pod.saved": "Αποθηκεύτηκε",
      "pod.delAsk": "Διαγραφή της εκπομπής «{name}»; Τα {n} επεισόδιά της μένουν ως έργα, απλώς φεύγουν από την εκπομπή.",
      "pod.sec.ep": "Αυτό το έργο ως επεισόδιο", "pod.epAdd": "Προσθήκη σε αυτή την εκπομπή",
      "pod.epOther": "Αυτό το έργο είναι επεισόδιο της εκπομπής «{name}».", "pod.f.n": "Αριθμός επεισοδίου", "pod.f.se": "Σεζόν", "pod.f.epType": "Είδος",
      "pod.f.date": "Ημερομηνία", "pod.epType.full": "Επεισόδιο", "pod.epType.trailer": "Τρέιλερ", "pod.epType.bonus": "Μπόνους",
      "pod.f.epTitle": "Τίτλος επεισοδίου", "pod.f.epDesc": "Σημειώσεις επεισοδίου", "pod.f.sound": "Ήχος", "pod.mono": "Μονοφωνικό",
      "pod.stereo": "Στερεοφωνικό", "pod.sizeHint": "Περίπου {s} την ώρα.", "pod.chapters": "{n} κεφάλαια από τα σημάδια",
      "pod.noChapters": "Χωρίς κεφάλαια: πρόσθεσε σημάδια στη γραμμή χρόνου για να γίνουν.", "pod.intro": "Εισαγωγή", "pod.chapter": "Κεφάλαιο",
      "pod.fileNone": "Δεν υπάρχει αρχείο επεισοδίου ακόμη.", "pod.fileReady": "Το αρχείο του επεισοδίου είναι έτοιμο: {d}, {s}.",
      "pod.stale": "Τα σημάδια άλλαξαν από τότε: φτιάξε ξανά το αρχείο για να ταιριάζουν τα κεφάλαια.", "pod.make": "Δημιουργία αρχείου επεισοδίου",
      "pod.remake": "Νέα δημιουργία αρχείου", "pod.fileMade": "Το αρχείο του επεισοδίου είναι έτοιμο", "pod.epSave": "Αποθήκευση",
      "pod.epLeave": "Αφαίρεση από την εκπομπή",
      "pod.leaveAsk": "Να αφαιρεθεί αυτό το έργο από την εκπομπή; Το αρχείο του επεισοδίου μένει στον δίσκο μέχρι να διαγράψεις το έργο.",
      "pod.untitledEp": "Επεισόδιο", "pod.sec.eps": "Επεισόδια",
      "pod.epsNone": "Δεν υπάρχουν επεισόδια ακόμη. Άνοιξε ένα έργο και πρόσθεσέ το σε αυτή την εκπομπή.", "pod.draft": "πρόχειρο",
      "pod.staleShort": "θέλει νέο αρχείο", "pod.sec.site": "Το site",
      "pod.siteHint": "Το ZIP έχει όλα όσα χρειάζεται η εκπομπή. Ανέβασε ό,τι περιέχει στη διεύθυνση του site, με τους φακέλους του. Μετά από κάθε νέο επεισόδιο κατέβασέ το ξανά και ανέβασέ το πάνω στο παλιό.",
      "pod.feedIs": "Διεύθυνση feed:", "pod.noFeed": "όρισε πρώτα τη διεύθυνση του site", "pod.copy": "Αντιγραφή διεύθυνσης feed",
      "pod.copied": "Η διεύθυνση του feed αντιγράφηκε", "pod.subscribe": "Παρακολούθηση στο Podcasts", "pod.zip": "Λήψη του site (ZIP)",
      "pod.zipBusy": "Φτιάχνεται το ZIP…", "pod.zipDone": "Έτοιμο. Ανέβασε το περιεχόμενό του στο {url}",
      "pod.staleAsk": "{n} επεισόδια έχουν κεφάλαια παλιότερα από τα σημάδια τους. Να γίνει το site έτσι κι αλλιώς;",
      "pod.miss.title": "Δώσε τίτλο στην εκπομπή", "pod.miss.author": "Γράψε ποιος τη φτιάχνει", "pod.miss.desc": "Γράψε περιγραφή",
      "pod.miss.url": "Όρισε τη διεύθυνση του site", "pod.miss.cover": "Διάλεξε εξώφυλλο", "pod.miss.eps": "Φτιάξε τουλάχιστον ένα αρχείο επεισοδίου",
      "pod.err.title": "Η εκπομπή χρειάζεται τίτλο.", "pod.err.url": "Η διεύθυνση του site πρέπει να είναι πλήρης διεύθυνση https.",
      "pod.err.email": "Αυτό το email δεν μοιάζει σωστό.", "pod.err.fund": "Ο σύνδεσμος υποστήριξης πρέπει να είναι διεύθυνση http ή https.",
      "pod.err.noDisk": "Ο δίσκος του orOS δεν είναι διαθέσιμος εδώ.", "pod.err.cover": "Η εικόνα δεν διαβάστηκε.",
      "pod.err.coverSmall": "Η εικόνα είναι μικρότερη από 1400 × 1400 pixel.", "pod.err.long": "Ένα επεισόδιο μπορεί να είναι έως τρεις ώρες.",
      "pod.err.missing": "Αυτά τα αρχεία δεν είναι σε αυτή τη συσκευή: {list}. Φτιάξε ξανά τα αρχεία των επεισοδίων εδώ ή περίμενε να συγχρονιστεί ο δίσκος.",
      "pod.err.big": "Το site είναι πάνω από 4 GB και δεν χωρά σε ZIP.",
      "pod.gh.h": "Δημοσίευση στο GitHub Pages", "pod.gh.hint": "Το Studio βάζει το site κατευθείαν σε ένα δικό σου repository στο GitHub, και το GitHub Pages το σερβίρει δωρεάν. Χρησιμοποίησε ένα repository μόνο για την εκπομπή. Το token χρειάζεται πρόσβαση μόνο σε αυτό, με Contents και Pages σε Read and write.", "pod.gh.newToken": "Φτιάξε token στο GitHub", "pod.gh.repo": "Repository (κάτοχος/όνομα)", "pod.gh.token": "Token", "pod.gh.tokenSet": "Υπάρχει αποθηκευμένο token μόνο σε αυτή τη συσκευή. Δεν συγχρονίζεται ποτέ.", "pod.gh.forget": "Ξέχνα το token", "pod.gh.go": "Δημοσίευση", "pod.gh.forgot": "Το token σβήστηκε από αυτή τη συσκευή.", "pod.gh.other": "Η διεύθυνση του site σου είναι {url}, αλλά το GitHub Pages σερβίρει αυτό το repository στο {pages}. Το feed δουλεύει μόνο στη διεύθυνση για την οποία φτιάχτηκε.", "pod.gh.step.repo": "Άνοιγμα του repository…", "pod.gh.step.feed": "Ανάγνωση του δημοσιευμένου feed…", "pod.gh.step.file": "Αποστολή αρχείου {i} από {n}…", "pod.gh.step.commit": "Αποθήκευση της νέας έκδοσης…", "pod.gh.step.pages": "Έλεγχος του GitHub Pages…", "pod.gh.done": "Δημοσιεύτηκε. Σε ένα με δύο λεπτά είναι online στο {url}", "pod.gh.same": "Δεν είχε αλλάξει τίποτα. Το site είναι στο {url}", "pod.gh.pagesOff": "Άνοιξε το GitHub Pages στις ρυθμίσεις του {repo} (Pages, branch main, φάκελος / root).", "pod.gh.err.repo": "Το repository δεν βρέθηκε. Γράψ' το ως κάτοχος/όνομα και έλεγξε ότι το token έχει πρόσβαση σε αυτό.", "pod.gh.err.token": "Επικόλλησε ένα token του GitHub (ξεκινά με github_pat_).", "pod.gh.err.store": "Αυτός ο browser δεν μπορεί να κρατήσει το token (ιδιωτικό παράθυρο;). Δεν στάλθηκε τίποτα.", "pod.gh.err.auth": "Το GitHub δεν δέχτηκε το token. Ίσως έληξε· φτιάξε καινούργιο.", "pod.gh.err.perm": "Το token δεν μπορεί να γράψει σε αυτό το repository. Δώσε του Contents: Read and write για αυτό.", "pod.gh.err.rate": "Το GitHub ζητά να περιμένεις λίγο πριν από άλλα αιτήματα. Δοκίμασε αργότερα.", "pod.gh.err.net": "Δεν υπήρξε σύνδεση με το GitHub. Έλεγξε τη σύνδεση και δοκίμασε ξανά.", "pod.gh.err.big": "Ένα αρχείο είναι πάνω από 75 MB, που το GitHub δεν το δέχεται. Κάνε το επεισόδιο πιο σύντομο ή με χαμηλότερο bitrate.", "pod.gh.err.http": "Το GitHub απάντησε με σφάλμα. Δεν χάθηκε τίποτα· δοκίμασε ξανά.", "pod.gh.err.moved": "Το repository άλλαξε κατά τη δημοσίευση. Δεν χάθηκε τίποτα· δοκίμασε ξανά.", "pod.gh.err.name": "Ένα όνομα αρχείου δεν γίνεται δεκτό στο GitHub.", "pod.dav.h": "Δημοσίευση σε Nextcloud ή WebDAV", "pod.dav.hint": "Το Studio βάζει το site σε έναν φάκελο στον δικό σου server (Nextcloud, ownCloud ή οποιονδήποτε server WebDAV) με τον λογαριασμό σου. Στο Nextcloud φτιάξε έναν φάκελο μόνο για την εκπομπή, μοιράσου τον με δημόσιο σύνδεσμο (χωρίς κωδικό, με επιτρεπτή λήψη) και φτιάξε έναν κωδικό εφαρμογής στις Ρυθμίσεις › Ασφάλεια. Οι εφαρμογές podcast διαβάζουν το site από τον δημόσιο σύνδεσμο (Nextcloud 29 ή νεότερο).", "pod.dav.url": "Ο φάκελος της εκπομπής (διεύθυνση WebDAV)", "pod.dav.share": "Δημόσιος σύνδεσμος του φακέλου", "pod.dav.user": "Όνομα χρήστη", "pod.dav.pass": "Κωδικός εφαρμογής", "pod.dav.passSet": "Υπάρχει αποθηκευμένος κωδικός μόνο σε αυτή τη συσκευή. Δεν συγχρονίζεται ποτέ.", "pod.dav.forget": "Ξέχνα τον κωδικό", "pod.dav.go": "Δημοσίευση", "pod.dav.forgot": "Ο κωδικός σβήστηκε από αυτή τη συσκευή.", "pod.dav.other": "Η διεύθυνση του site σου είναι {url}, αλλά ο δημόσιος σύνδεσμος σερβίρει αυτόν τον φάκελο στο {pub}. Το feed δουλεύει μόνο στη διεύθυνση για την οποία φτιάχτηκε.", "pod.dav.step.folder": "Άνοιγμα του φακέλου…", "pod.dav.step.feed": "Ανάγνωση του δημοσιευμένου feed…", "pod.dav.done": "Δημοσιεύτηκε. Είναι online στο {url}", "pod.dav.err.url": "Γράψε τη διεύθυνση WebDAV του φακέλου, που ξεκινά με https:// (στο Nextcloud: Αρχεία › Ρυθμίσεις › WebDAV και μετά η διαδρομή του φακέλου).", "pod.dav.err.share": "Επικόλλησε τον δημόσιο σύνδεσμο του φακέλου, όπως https://cloud.example.com/s/AbCdEf123.", "pod.dav.err.user": "Γράψε το όνομα χρήστη σου σε αυτόν τον server.", "pod.dav.err.pass": "Επικόλλησε έναν κωδικό εφαρμογής για αυτόν τον λογαριασμό.", "pod.dav.err.store": "Αυτός ο browser δεν μπορεί να κρατήσει τον κωδικό (ιδιωτικό παράθυρο;). Δεν στάλθηκε τίποτα.", "pod.dav.err.auth": "Ο server δεν δέχτηκε το όνομα χρήστη ή τον κωδικό εφαρμογής.", "pod.dav.err.perm": "Αυτός ο λογαριασμός δεν μπορεί να γράψει σε αυτόν τον φάκελο.", "pod.dav.err.folder": "Ο φάκελος δεν βρέθηκε. Έλεγξε τη διεύθυνση WebDAV.", "pod.dav.err.moved": "Το feed άλλαξε στον server την ώρα της δημοσίευσης (άλλη συσκευή;). Δεν χάθηκε τίποτα· δοκίμασε ξανά.", "pod.dav.err.big": "Ένα αρχείο είναι πολύ μεγάλο για τον server ή το relay (έως 95 MB μέσω του relay). Κάνε το επεισόδιο πιο σύντομο ή με χαμηλότερο bitrate.", "pod.dav.err.full": "Ο server δεν έχει άλλο χώρο για αυτά τα αρχεία.", "pod.dav.err.http": "Ο server απάντησε με σφάλμα. Δεν χάθηκε τίποτα· δοκίμασε ξανά.", "pod.dav.err.net": "Ο server δεν βρέθηκε μέσω του relay. Έλεγξε τη σύνδεση και δοκίμασε αργότερα.", "pod.dav.err.cors": "Ο server δεν φτάνει από τον browser και δεν επιτράπηκε το relay του orOS γι' αυτόν. Έλεγξε τη σύνδεση ή δημοσίευσε ξανά και επίτρεψέ το.", "pod.dav.err.target": "Το relay φτάνει μόνο σε servers με διεύθυνση https στις συνηθισμένες θύρες.", "pod.dav.err.notdav": "Αυτή η διεύθυνση δεν είναι φάκελος WebDAV.", "pod.dav.err.name": "Ένα όνομα αρχείου δεν γίνεται δεκτό στον server.", "pod.page.feed": "Feed RSS", "pod.page.support": "Υποστήριξη",
      "pod.page.episode": "Επεισόδιο", "pod.page.season": "Σεζόν", "pod.page.credit": "Φτιαγμένο με το orOS Studio", "pod.cat.Arts": "Τέχνες",
      "pod.cat.Business": "Επιχειρήσεις", "pod.cat.Comedy": "Κωμωδία", "pod.cat.Education": "Εκπαίδευση", "pod.cat.Fiction": "Μυθοπλασία",
      "pod.cat.Government": "Δημόσια διοίκηση", "pod.cat.History": "Ιστορία", "pod.cat.Health & Fitness": "Υγεία & φυσική κατάσταση",
      "pod.cat.Kids & Family": "Παιδιά & οικογένεια", "pod.cat.Leisure": "Ελεύθερος χρόνος", "pod.cat.Music": "Μουσική", "pod.cat.News": "Ειδήσεις",
      "pod.cat.Religion & Spirituality": "Θρησκεία & πνευματικότητα", "pod.cat.Science": "Επιστήμη", "pod.cat.Society & Culture": "Κοινωνία & πολιτισμός",
      "pod.cat.Sports": "Αθλητισμός", "pod.cat.Technology": "Τεχνολογία", "pod.cat.True Crime": "Αληθινά εγκλήματα",
      "pod.cat.TV & Film": "Τηλεόραση & κινηματογράφος",
      "bits.16": "16 bit", "bits.24": "24 bit", "rate.44100": "44,1 kHz", "rate.48000": "48 kHz",
      "export.loop": "Το loop: από {a} έως {b}.", "export.all": "Όλο το τραγούδι: από {a} έως {b}.",
      "export.busy": "Γίνεται η μίξη…", "export.empty": "Δεν υπάρχει ακόμη κάτι για εξαγωγή.",
      "more.title": "Ρυθμίσεις Studio", "sec.audio": "Κάρτα ήχου", "f.input": "Είσοδος (ηχογράφηση)", "f.output": "Έξοδος",
      "dev.default": "Προεπιλογή συστήματος", "dev.n": "Συσκευή {n}",
      "out.hint": "Αυτός ο browser παίζει πάντα από την έξοδο του συστήματος.",
      "sec.latency": "Διόρθωση ηχογράφησης", "f.latency": "Μετακίνησε τις νέες λήψεις νωρίτερα κατά", "ll.on": "Χαμηλή καθυστέρηση (orOS USB)", "ll.buf": "Buffer", "ll.ms": "{n} δείγματα · {ms} ms", "ll.hint": "Ο ίδιος διακόπτης με το Σύστημα › Ήχος › Χαμηλή καθυστέρηση: μικρό buffer ήχου για όλα τα προγράμματα και ο επεξεργαστής στο φουλ. Καταναλώνει περισσότερη μπαταρία.", "ll.now": "Αυτός ο browser καθυστερεί τον ήχο περίπου {n} ms στην έξοδο.", "ll.restart": "Το υπόλοιπο (η χαμηλή καθυστέρηση του πυρήνα) ισχύει από την επόμενη εκκίνηση.", "ll.err": "Ο διακόπτης δεν άλλαξε. Δοκίμασε από το Σύστημα › Ήχος.",
      "lat.hint": "Αν οι λήψεις πέφτουν αργά σε σχέση με τον μετρονόμο, ανέβασέ το μέχρι να συμπέσουν. Η καθυστέρηση εξόδου που δηλώνει ο browser αφαιρείται ήδη.",
      "io.mode": "Ηχογράφηση και ακρόαση μέσω", "io.browser": "Αυτού του browser", "io.bridge": "orOS Bridge (η κάρτα ήχου σου)", "io.hint": "Το orOS Bridge ανοίγει το ίδιο την κάρτα ήχου σου (Windows Audio, ASIO®, JACK, PipeWire ή ALSA): κάθε λήψη γράφει τις εισόδους που διαλέγεις, σε συγχρονισμό με αυτό που ακούς. Άκου από την παρακολούθηση της ίδιας της κάρτας ή μέσα από ένα plugin (πιο κάτω). Η διόρθωση ηχογράφησης πιο κάτω προστίθεται επιπλέον.", "io.be": "Σύστημα ήχου", "io.in": "Ηχογράφηση από την κάρτα", "io.ch": "Είσοδοι", "io.out": "Ακρόαση από την κάρτα", "io.ex": "Κοινή χρήση", "io.shared": "Κοινή με άλλα προγράμματα", "io.excl": "Αποκλειστική (η μικρότερη καθυστέρηση, τα άλλα προγράμματα σωπαίνουν)", "io.test": "Έλεγχος εισόδων", "io.refresh": "Ψάξε ξανά", "io.noBridge": "Το orOS Bridge δεν τρέχει. Άνοιξέ το σε αυτόν τον υπολογιστή και πάτα Σύνδεση.", "io.looking": "Αναζήτηση καρτών ήχου…", "io.old": "Αυτό το orOS Bridge δεν ανοίγει ακόμη κάρτες ήχου. Πάρε την έκδοση 0.3.0 ή νεότερη.", "io.notRunning": "{name} (δεν τρέχει)", "io.nIn": "{n} κανάλια", "io.one": "Είσοδος {n}", "io.pair": "Είσοδοι {a} + {b} (στέρεο)", "io.all": "Κάθε είσοδος σε δικό της κανάλι ({n})", "io.ready": "Έτοιμο: η Ηχογράφηση περνά τώρα από το {name}.", "io.none": "Δεν βρέθηκε κάρτα ήχου. Είναι συνδεδεμένη; Πάτα Ψάξε ξανά.", "io.testing": "Η κάρτα είναι ανοιχτή στα {sr} Hz, περίπου {ms} ms πήγαινε-έλα. Παίξε ή τραγούδησε για να δεις τους μετρητές.", "io.openFail": "Η κάρτα ήχου δεν άνοιξε. {why}", "io.prep": "Ετοιμάζεται το τραγούδι για την κάρτα ήχου…", "io.pairFirst": "Σύνδεσε πρώτα το orOS Bridge: Ρυθμίσεις › Ηχογράφηση και ακρόαση μέσω.", "io.lost": "Ο υπολογιστής δεν πρόλαβε: λείπουν {n} s από τη λήψη.", "io.fx": "Ακρόαση μέσα από plugin", "io.fxNone": "Χωρίς plugin (η παρακολούθηση της ίδιας της κάρτας)", "io.fxHint": "Ακούς τις εισόδους μέσα από αυτό το plugin όσο παίζεις και ηχογραφείς, στις εξόδους 1 και 2 της κάρτας. Φόρεσε ακουστικά: ένα μικρόφωνο κοντά σε ηχεία σφυρίζει. Κλείσε την άμεση παρακολούθηση της κάρτας, αλλιώς θα ακούς τον εαυτό σου δύο φορές.", "io.fxGain": "Ένταση του plugin", "io.fxRec": "Μια λήψη γράφει", "io.fxDry": "Τις εισόδους όπως έρχονται (το plugin μένει στο κανάλι)", "io.fxWet": "Τον ήχο του plugin", "io.fxTesting": "Η κάρτα είναι ανοιχτή στα {sr} Hz. Ακούς τις εισόδους μέσα από το {name}, περίπου {ms} ms από την είσοδο ως τα αυτιά σου. Παίξε ή τραγούδησε και ρύθμισε τον ήχο στο παράθυρό του.", "io.fxOld": "Αυτό το orOS Bridge δεν τρέχει ακόμη plugin σε είσοδο. Πάρε την έκδοση 0.5.0 ή νεότερη.", "io.fxFail": "Το {name} δεν μπόρεσε να τρέξει στην είσοδο. Η λήψη συνεχίζει χωρίς αυτό.", "io.fxSlow": "Το {name} δεν πρόλαβε την κάρτα ήχου και σταμάτησε. Δοκίμασε μεγαλύτερο buffer στις ρυθμίσεις της κάρτας.", "io.fxFailed": "Το {name} σταμάτησε να λειτουργεί και απενεργοποιήθηκε.", "io.fxWinFirst": "Πάτα πρώτα Έλεγχος εισόδων: το plugin ανοίγει μαζί με την κάρτα.", "io.midi": "Πληκτρολόγιο MIDI", "io.noKeys": "Δεν βρέθηκε πληκτρολόγιο MIDI", "io.fxInstHint": "Παίξε στο πληκτρολόγιο MIDI σου: το orOS Bridge το διαβάζει το ίδιο και το όργανο ακούγεται στις εξόδους 1 και 2 της κάρτας. Ηχογράφησε σε κανάλι οργάνου: η λήψη κρατά τις νότες που έπαιξες και το κανάλι κρατά το όργανο, έτοιμο για πάγωμα.", "io.fxInstTesting": "Η κάρτα είναι ανοιχτή στα {sr} Hz. Παίξε στο πληκτρολόγιο: το {name} απαντά σε περίπου {ms} ms. Ρύθμισε τον ήχο του στο παράθυρό του.", "io.fxNoKeys": "Διάλεξε το πληκτρολόγιο MIDI που παίζει το {name}: Ρυθμίσεις › Ακρόαση μέσα από plugin.",
      "sec.metro": "Μετρονόμος", "f.metroVol": "Ένταση μετρονόμου",
      "disk.vault": "Τα αρχεία ήχου μένουν στον δίσκο του orOS (Studio/audio) και το Vault Drive τα μεταφέρει στις άλλες συσκευές σου.",
      "disk.local": "Τα αρχεία ήχου μένουν στον δίσκο του orOS (Studio/audio), σε αυτή τη συσκευή. Άνοιξε το sync και το Vault Drive για να τα έχεις και στις άλλες συσκευές σου.",
      "clip.missing": "Ο ήχος δεν έχει φτάσει ακόμη σε αυτή τη συσκευή", "clip.loading": "Φόρτωση…", "clip.bad": "Ο ήχος δεν διαβάζεται",
      "busy.import": "Διαβάζεται το {name}…", "busy.saveTake": "Αποθηκεύεται η λήψη…",
      "toast.saveFail": "Δεν αποθηκεύτηκε: ο χώρος είναι γεμάτος",
      "rpp.opened": "Το {name} άνοιξε από το REAPER: {t} κανάλια, {c} clips.", "rpp.diff": "Διαφορές: {list}.",
      "rpp.bad": "Το {name} δεν είναι έργο REAPER που μπορεί να διαβάσει το Studio",
      "rpp.r.sig": "ρυθμός που δεν έχει το Studio (μπήκε 4/4)", "rpp.r.plugin": "εφέ που δεν είναι εφέ NULL JSFX του Studio",
      "rpp.r.fxmax": "εφέ πέρα από το όριο μιας αλυσίδας", "rpp.r.state": "εφέ με ρυθμίσεις που δεν διαβάστηκαν (μπήκαν οι αρχικές)",
      "rpp.r.param": "ρύθμιση εφέ που δεν ξέρει το Studio", "rpp.r.env": "αυτοματισμός ρύθμισης που δεν ξέρει το Studio",
      "rpp.r.abspath": "αρχείο ήχου έξω από τον φάκελο του έργου", "rpp.r.nobase": "δεν βρέθηκαν οι ήχοι: άνοιξε το έργο από τον φάκελό του στο orOS Drive, στα Αρχεία",
      "rpp.r.outside": "αρχείο ήχου έξω από το orOS Drive", "rpp.r.muted": "item σε σίγαση (έμεινε έξω)", "rpp.r.takes": "item με takes MIDI ή πάνω από 16 (μπήκε το ενεργό)",
      "rpp.r.nosource": "item χωρίς πηγή", "rpp.r.section": "κομμάτι πηγής (μπήκε όλο το αρχείο)", "rpp.r.srckind": "πηγή που δεν παίζει το Studio",
      "rpp.r.notes": "item MIDI με περισσότερες νότες από όσες χωράει ένα clip", "rpp.r.chanmode": "item που παίζει ένα κανάλι (παίζουν και τα δύο)",
      "rpp.r.mainsend": "κανάλι που δεν παίζει στον φάκελο ή στο master (στο Studio παίζει)", "rpp.r.trackenv": "αυτοματισμός έντασης, pan ή σίγασης καναλιού (έμεινε έξω)", "rpp.r.takeenv": "καμπύλη pan ή σίγασης ενός take, ή καμπύλη έντασης take σε κλίμακα fader (έμεινε έξω)",
      "rpp.r.prefx": "send πριν από τα εφέ (στέλνει μετά τα εφέ)", "rpp.r.tracks": "περισσότερα κανάλια από όσα χωράει το Studio", "rpp.r.clips": "περισσότερα items από όσα χωράει το Studio",
      "rpp.r.masterenv": "αυτοματισμός στα εφέ του master", "rpp.r.print": "τυπωμένο take του Studio που το clip του άλλαξε στο REAPER (χρησιμοποιείται το take από το οποίο τυπώθηκε)", "rpp.r.tempomap": "αλλαγές τέμπο (το MIDI ακολουθεί το πρώτο τέμπο)",
      "toast.dataBig": "Τα έργα του Studio είναι πολύ μεγάλα για τον χώρο της συσκευής (3 MB). Αφαίρεσε πρώτα clips ή παλιά έργα.", "toast.noAudio": "Αυτός ο browser δεν παίζει ήχο",
      "toast.noDisk": "Ο δίσκος του orOS δεν είναι διαθέσιμος, οπότε ο ήχος δεν μπορεί να κρατηθεί",
      "toast.writeFail": "Ο ήχος δεν γράφτηκε στον δίσκο του orOS",
      "toast.tooBig": "Το {name} είναι μεγαλύτερο από 1 GB", "toast.badFile": "Το {name} δεν είναι ήχος που διαβάζει αυτός ο browser",
      "toast.imported": "Εισήχθη: {name}", "toast.maxTracks": "Ένα έργο έχει έως {n} κανάλια",
      "toast.maxClips": "Ένα έργο έχει έως {n} clips",
      "toast.noClip": "Διάλεξε πρώτα ένα clip", "toast.noSplit": "Βάλε τον δείκτη μέσα στο clip για να το κόψεις",
      "toast.clipDeleted": "Το clip διαγράφηκε", "toast.trackDeleted": "Το κανάλι διαγράφηκε", "toast.projDeleted": "Το έργο διαγράφηκε",
      "lic.btn": "Στοιχεία ήχου", "lic.title": "Από πού είναι αυτός ο ήχος", "lic.hint": "Γράψε ποιος έφτιαξε τον ήχο και με ποια άδεια, ώστε το τραγούδι να τον αναφέρει. Τα στοιχεία μένουν με τον ήχο σε κάθε συσκευή.",
      "lic.f.title": "Τίτλος", "lic.f.by": "Δημιουργός", "lic.f.k": "Άδεια", "lic.f.url": "Σύνδεσμος (σελίδα του ήχου ή της άδειας)", "lic.none": "Δεν έχει οριστεί",
      "lic.cc0": "CC0 (χωρίς δικαιώματα)", "lic.by": "CC BY (αναφορά δημιουργού)", "lic.by-sa": "CC BY-SA (αναφορά δημιουργού, ίδια άδεια)",
      "lic.pd": "Κοινό κτήμα", "lic.own": "Δικός μου ήχος", "lic.other": "Άλλη (ισχύουν οι δικοί της όροι)",
      "stm.btn": "Διαχωρισμός…",
      "stm.title": "Διαχωρισμός φωνής και οργάνων",
      "stm.of": "{name} ({t})",
      "stm.parts4": "4 μέρη: φωνή, τύμπανα, μπάσο, υπόλοιπα",
      "stm.parts2": "2 μέρη: φωνή και ορχηστρικό",
      "stm.how": "Κάθε μέρος μπαίνει σε νέο κανάλι, στην ίδια θέση, από όλο τον ήχο αυτού του clip. Το κανάλι του clip μπαίνει σε σίγαση, δεν σβήνεται. Όλα γίνονται σε αυτή τη συσκευή με το Demucs (Meta, MIT)· τίποτα δεν ανεβαίνει πουθενά.",
      "stm.rights": "Τα μέρη από τραγούδι άλλου είναι για δική σου χρήση (εξάσκηση, karaoke, μελέτη), εκτός αν η άδειά του επιτρέπει περισσότερα.",
      "stm.download": "Την πρώτη φορά κατεβαίνουν περίπου {mb} MB, μία φορά, και μένουν σε αυτή τη συσκευή.",
      "stm.time": "Σε αυτή τη συσκευή θέλει περίπου {n} λεπτά.",
      "stm.resume": "Ένας διαχωρισμός αυτού του ήχου σταμάτησε στο {n}%: συνεχίζει από εκεί.",
      "stm.long": "Ήχος πάνω από {n} λεπτά δεν διαχωρίζεται. Κόψ' τον πρώτα σε κομμάτια.",
      "stm.tracks": "Χρειάζονται {n} ελεύθερα κανάλια (ένα έργο έχει έως {max}). Σβήσε ένα κανάλι ή διάλεξε 2 μέρη.",
      "stm.phone": "Στο κινητό είναι αργό και ζεσταίνεται: κράτα το στον φορτιστή και την οθόνη ανοιχτή.",
      "stm.go": "Διαχωρισμός",
      "stm.forget": "Αφαίρεση μοντέλου",
      "stm.forgotten": "Το μοντέλο διαχωρισμού αφαιρέθηκε από αυτή τη συσκευή",
      "stm.keepOpen": "Κράτα το Studio ανοιχτό. Αν κλείσει, ο επόμενος διαχωρισμός αυτού του ήχου συνεχίζει από εκεί που σταμάτησε.",
      "stm.prep": "Ετοιμάζω τον ήχο…",
      "stm.dl": "Κατέβασμα μοντέλου: {n}%",
      "stm.working": "Διαχωρισμός: {n}%",
      "stm.left": "Διαχωρισμός: {n}%, απομένουν περίπου {t}",
      "stm.save": "Αποθήκευση: {name}…",
      "stm.done": "Έγινε διαχωρισμός σε {n} κανάλια",
      "stm.stopped": "Σταμάτησε. Ο επόμενος διαχωρισμός αυτού του ήχου συνεχίζει από εκεί.",
      "stm.k.vocals": "Φωνή",
      "stm.k.drums": "Τύμπανα",
      "stm.k.bass": "Μπάσο",
      "stm.k.other": "Υπόλοιπα",
      "stm.k.inst": "Ορχηστρικό",
      "vc.btn": "Καθαρισμός φωνής…",
      "vc.title": "Καθαρισμός φωνής",
      "vc.strength": "Πόσος θόρυβος να φύγει",
      "vc.k.gentle": "Ήπιο",
      "vc.k.medium": "Μέτριο",
      "vc.k.full": "Πλήρες",
      "vc.all": "Όλες οι φωνές του έργου ({n} ήχοι)",
      "vc.preview": "Άκου 10 δευτερόλεπτα:",
      "vc.before": "Πριν",
      "vc.after": "Μετά",
      "vc.previewing": "Καθαρίζω 10 δευτερόλεπτα…",
      "vc.how": "Βγάζει τον θόρυβο του φόντου (βουητό, σφύριγμα, ανεμιστήρες, κίνηση, τον χώρο) από την ομιλία. Είναι φτιαγμένο για φωνές: σε μουσική μπορεί να χαλάσει τον ήχο. Ο καθαρός ήχος γίνεται νέο αρχείο και τον παίζουν τα κλιπ· το αρχικό μένει στον δίσκο και η Αναίρεση το φέρνει πίσω. Τρέχει σε αυτή τη συσκευή με το DeepFilterNet3 (MIT)· τίποτα δεν ανεβαίνει.",
      "vc.download": "Την πρώτη φορά κατεβαίνουν μία φορά περίπου {mb} MB και μένουν σε αυτή τη συσκευή.",
      "vc.time": "Σε αυτή τη συσκευή θέλει περίπου {t}.",
      "vc.sec": "{n} δευτ.", "vc.timeLt": "Σε αυτή τη συσκευή θέλει λιγότερο από ένα λεπτό.",
      "vc.min": "{n} λεπτά",
      "vc.go": "Καθαρισμός",
      "vc.prep": "Ετοιμάζω τον ήχο…",
      "vc.dl": "Κατεβάζω τον καθαριστή… {n}%",
      "vc.working": "Καθαρίζω… {n}%",
      "vc.left": "Καθαρίζω… {n}% (μένουν περίπου {t})",
      "vc.save": "Αποθηκεύω το {name}…",
      "vc.done": "Η φωνή καθάρισε ({n}). Η Αναίρεση φέρνει πίσω το αρχικό.",
      "vc.stopped": "Ο καθαρισμός σταμάτησε",
      "vc.forget": "Αφαίρεση του καθαριστή",
      "vc.forgotten": "Ο καθαριστής φωνής αφαιρέθηκε από αυτή τη συσκευή",
      "vc.name": "{name} (καθαρό)",
      "vc.keepOpen": "Κράτα το Studio ανοιχτό μέχρι να τελειώσει.",
      "vc.err.download": "Ο καθαριστής δεν κατέβηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.",
      "vc.err.hash": "Η λήψη χάλασε. Δοκίμασε ξανά.",
      "vc.err.quota": "Δεν υπάρχει αρκετός χώρος σε αυτή τη συσκευή.",
      "vc.err.memory": "Τελείωσε η μνήμη της συσκευής. Κλείσε άλλες εφαρμογές ή καθάρισε μικρότερο ήχο.",
      "vc.err.unavailable": "Ο καθαριστής φωνής δεν είναι ακόμα διαθέσιμος.",
      "vc.err.missing": "Το αρχείο ήχου δεν είναι σε αυτή τη συσκευή.",
      "vc.err.moved": "Άνοιξε άλλο έργο, οπότε δεν άλλαξε τίποτα.",
      "vc.err.long": "Ήχος πάνω από 3 ώρες δεν καθαρίζεται.",
      "vc.err.engine": "Αυτό δεν δούλεψε σε αυτή τη συσκευή.",
      "vc.err.cancelled": "Σταμάτησε",
      "vc.err.empty": "Δεν υπάρχει κάτι για επεξεργασία.",
      "tm.btn": "Σε MIDI…",
      "tm.hum": "Σφύρα ή τραγούδα σε MIDI…",
      "tm.title": "Ήχος σε νότες MIDI",
      "tm.humHint": "Πάτα Ηχογράφηση και σιγοτραγούδα, σφύρα ή τραγούδα μια μελωδία (έως 60 δευτερόλεπτα). Οι νότες μπαίνουν στη θέση αναπαραγωγής.",
      "tm.rec": "Ηχογράφηση",
      "tm.stop": "Στοπ",
      "tm.again": "Ξανά ηχογράφηση",
      "tm.kind": "Τι παίζει",
      "tm.k.melody": "Μελωδία (φωνή, σφύριγμα, μία γραμμή)",
      "tm.k.poly": "Συγχορδίες (πιάνο, κιθάρα)",
      "tm.sens": "Πόσες νότες",
      "tm.s2": "Λιγότερες",
      "tm.s3": "Κανονικά",
      "tm.s4": "Περισσότερες",
      "tm.quant": "Ευθυγράμμιση στο πλέγμα",
      "tm.q0": "Όχι",
      "tm.q8": "Όγδοα",
      "tm.q16": "Δέκατα έκτα",
      "tm.inst": "Όργανο",
      "tm.how": "Οι νότες μπαίνουν σε νέο κανάλι οργάνου· ο ίδιος ο ήχος δεν αλλάζει. Τα τύμπανα δεν γίνονται νότες, και ένα όργανο τη φορά δουλεύει καλύτερα. Η Εξαγωγή MIDI στο νέο κλιπ αποθηκεύει αρχείο .mid. Τρέχει σε αυτή τη συσκευή με το Basic Pitch (Spotify, Apache-2.0)· τίποτα δεν ανεβαίνει.",
      "tm.download": "Την πρώτη φορά κατεβαίνουν μία φορά 0,2 MB και μένουν σε αυτή τη συσκευή.",
      "tm.go": "Φτιάξε νότες",
      "tm.working": "Ακούω… {n}%",
      "tm.done": "{n} νότες σε νέο κανάλι οργάνου",
      "tm.doneCut": "Οι πρώτες {max} νότες είναι σε νέο κανάλι οργάνου (ένα κλιπ χωράει έως {max})",
      "tm.track": "{name} (MIDI)",
      "tm.humName": "Μελωδία από φωνή",
      "tm.tracks": "Χρειάζεται νέο κανάλι και το έργο έχει ήδη {max}. Σβήσε πρώτα ένα κανάλι.",
      "tm.long": "Κλιπ πάνω από {n} λεπτά δεν γίνεται νότες. Χώρισέ το πρώτα.",
      "tm.err.empty": "Δεν ακούστηκαν νότες. Δοκίμασε «Περισσότερες» ή πιο καθαρή ηχογράφηση.",
      "tm.err.mic": "Το μικρόφωνο δεν άνοιξε. Επίτρεψέ το στο orOS και δοκίμασε ξανά.",
      "stm.err.download": "Το μοντέλο δεν κατέβηκε. Έλεγξε τη σύνδεση και δοκίμασε ξανά.",
      "stm.err.hash": "Το αρχείο που κατέβηκε δεν ήταν το σωστό, οπότε δεν κρατήθηκε. Δοκίμασε αργότερα.",
      "stm.err.quota": "Δεν υπάρχει αρκετός χώρος σε αυτή τη συσκευή για το μοντέλο ή τα μέρη.",
      "stm.err.long": "Ο ήχος είναι πολύ μεγάλος για διαχωρισμό.",
      "stm.err.memory": "Η μνήμη της συσκευής δεν έφτασε. Κλείσε άλλες εφαρμογές και καρτέλες και δοκίμασε ξανά.",
      "stm.err.unavailable": "Ο διαχωρισμός δεν είναι ακόμα διαθέσιμος σε αυτή την έκδοση.",
      "stm.err.missing": "Ο ήχος αυτού του clip δεν έχει έρθει ακόμα σε αυτή τη συσκευή.",
      "stm.err.moved": "Το έργο άλλαξε την ώρα του διαχωρισμού. Δεν προστέθηκε τίποτα.",
      "stm.err.engine": "Ο διαχωρισμός σταμάτησε με σφάλμα. Δοκίμασε ξανά.",
      "lic.badUrl": "Ο σύνδεσμος πρέπει να αρχίζει με http:// ή https://", "lic.saved": "Τα στοιχεία του ήχου αποθηκεύτηκαν",
      "cr.sec": "Αναφορές", "cr.hint": "Το τραγούδι έχει ήχους που η άδειά τους ζητά να αναφέρεται ο δημιουργός. Βάλε αυτό το κείμενο εκεί που θα το δημοσιεύσεις.",
      "cr.hintAll": "Από πού είναι οι ήχοι του τραγουδιού:", "cr.copy": "Αντιγραφή", "cr.save": "Αποθήκευση ως κείμενο", "cr.copied": "Οι αναφορές αντιγράφηκαν",
      "cr.head": "Ήχοι στο «{name}»:", "cr.line": "«{title}»", "cr.by": "από {by}", "cr.lic": "άδεια: {lic}",
      "toast.undo": "Αναίρεση", "toast.file": "Αποθηκεύτηκε", "toast.missing": "Κάποιος ήχος δεν έχει φτάσει ακόμη σε αυτή τη συσκευή", "toast.fetching": "Κατεβάζω τους ήχους του τραγουδιού από το orOS Drive…",
      "oros.sec": "Αρχείο orOS", "oros.save": "Αποθήκευση ως αρχείο orOS (.orosstudio)", "oros.open": "Άνοιγμα αρχείου orOS…",
      "oros.folder": "Αποσυμπιεσμένος φάκελος orOS…", "oros.hint": "Ένα αρχείο με όλο το έργο: κανάλια, clips, νότες, εφέ, αυτοματισμούς και τον ήχο.",
      "oros.reading": "Διαβάζεται ο ήχος… {n}%", "oros.packing": "Πακετάρεται το έργο… {n}%", "oros.opening": "Ανοίγει το {name}… {n}%",
      "oros.copying": "Ο ήχος αντιγράφεται στον δίσκο… {n} από {m}", "oros.opened": "Άνοιξε ως νέο έργο: {name}",
      "oros.newer": "Το αρχείο φτιάχτηκε από νεότερο orOS. Ενημέρωσε το orOS για να το ανοίξεις.", "oros.bad": "Το {name} δεν είναι έργο Studio που διαβάζει το orOS",
      "oros.missing": "{n} αρχεία ήχου δεν έχουν φτάσει ακόμη σε αυτή τη συσκευή, οπότε έμειναν έξω", "oros.fail": "Το αρχείο orOS δεν φτιάχτηκε",
      "oros.w.tempo": "Ρυθμός", "oros.w.length": "Διάρκεια", "oros.w.audio": "Ήχος", "oros.w.inst": "Όργανο", "oros.w.clips": "clips",
      "oros.w.notes": "νότες", "oros.w.muted": "σίγαση", "oros.w.solo": "σόλο", "oros.w.markers": "Σημάδια",
      "toast.noMic": "Δεν άνοιξε μικρόφωνο ή είσοδος", "toast.recMax": "Μια λήψη κρατά έως 30 λεπτά",
      "toast.recSaved": "Η λήψη αποθηκεύτηκε στο {name}", "toast.recFail": "Η λήψη δεν αποθηκεύτηκε",
      "toast.armed": "Η ηχογράφηση πάει στο {name}", "toast.noRec": "Αυτός ο browser δεν ηχογραφεί εδώ",
      "toast.recEmpty": "Δεν ηχογραφήθηκε τίποτα",
      "live.playing": "Αναπαραγωγή", "live.stopped": "Σταμάτησε", "live.recording": "Ηχογράφηση",
      "fx.btn": "FX", "fx.open": "Εφέ", "fx.openMaster": "Εφέ του master", "fx.title": "Εφέ: {name}",
      "fx.empty": "Κανένα εφέ ακόμη. Πρόσθεσε ένα: παίζουν με τη σειρά, από πάνω προς τα κάτω.", "fx.addBtn": "+ Εφέ", "fx.add": "Προσθήκη",
      "fx.search": "Αναζήτηση εφέ", "fx.none": "Κανένα εφέ δεν ταιριάζει.", "fx.on": "Ενεργό", "fx.remove": "Αφαίρεση",
      "fx.removed": "Το εφέ αφαιρέθηκε", "fx.max": "Μια αλυσίδα έχει έως {n} εφέ", "fx.controls": "Όλα τα χειριστήρια",
      "fx.gfx": "Περιβάλλον του {name}", "fx.unknown": "Άγνωστο εφέ ({id})",
      "fx.unknownHint": "Αυτό το εφέ έρχεται από νεότερο Studio. Κρατιέται, αλλά δεν παίζει εδώ.",
      "fx.cat1": "Ένα ρυθμιστικό", "fx.cat2": "Βασικά", "fx.cat3": "Προχωρημένα", "fx.catAssist": "Υποβοηθούμενα", "fx.catMidi": "MIDI", "fx.catInst": "Όργανα",
      "fx.noFile": "Κανένα αρχείο", "fx.chooseFile": "Επιλογή αρχείου", "fx.tunHas": "User {n}: {name}", "fx.tunNone": "User {n}: κανένα αρχείο Scala σε αυτό το τραγούδι (παίζει Equal)",
      "fx.tunLoad": "Φόρτωση αρχείου Scala", "fx.tunWhere": "Φορτώστε ένα στο Όλα τα χειριστήρια › Tuning.", "fx.tunDrop": "Αφαίρεση", "fx.tunSet": "User {n} αυτού του τραγουδιού: {name}",
      "fx.tunBad": "{name}: δεν είναι κλίμακα Scala που διαβάζει το NULL", "fx.tun12": "{name}: το NULL παίζει μόνο κλίμακες 12 φθόγγων", "fx.failed": "Το {name} σταμάτησε: παρακάμπτεται",
      "fx.noCatalog": "Τα εφέ δεν φόρτωσαν.", "fx.credit": "Εφέ: NULL JSFX του Christos Koulaxizis (nulljsfx.tech), άδεια MIT.",
      "rm.title": "Τηλεχειρισμός", "rm.sec": "Τηλεχειρισμός", "rm.host": "Σύνδεση tablet ή κινητού", "rm.join": "Χειρισμός του Studio άλλης συσκευής",
      "rm.hint": "Στο tablet ή στο κινητό σκάναρε το QR με την κάμερα ή με την εφαρμογή Remote for orOS Studio, ή άνοιξε Studio › Ρυθμίσεις › Χειρισμός του Studio άλλης συσκευής και γράψε αυτόν τον κωδικό.",
      "rm.start": "Εμφάνιση κωδικού", "rm.newCode": "Νέος κωδικός", "rm.stop": "Αποσύνδεση", "rm.off": "Χωρίς σύνδεση.",
      "rm.connecting": "Σύνδεση…", "rm.waitRemote": "Αναμονή για το tablet ή το κινητό…", "rm.waitHost": "Αναζήτηση του Studio στο PC με αυτόν τον κωδικό…",
      "rm.direct": "Απευθείας σύνδεση (ίδιο δίκτυο).", "rm.relay": "Σύνδεση μέσω internet (relay του orOS).", "rm.closed": "Αποσυνδέθηκε.",
      "rm.joined": "Συνδέθηκε {dev} και χειρίζεται το Studio", "rm.dev.tablet": "tablet", "rm.dev.phone": "κινητό", "rm.dev.computer": "υπολογιστής",
      "rm.joinTitle": "Χειρισμός του Studio άλλης συσκευής", "rm.joinHint": "Στο PC άνοιξε Studio › Ρυθμίσεις › Σύνδεση tablet ή κινητού και σκάναρε το QR του ή γράψε εδώ τον 6ψήφιο κωδικό.",
      "rm.code": "Κωδικός", "rm.go": "Σύνδεση", "rm.badCode": "Γράψε τα 6 ψηφία που δείχνει το PC.", "rm.exit": "Τέλος χειρισμού",
      "rm.scan": "Σάρωση του QR", "rm.scanStop": "Κλείσιμο κάμερας", "rm.scanHint": "Στρέψε την κάμερα στον κωδικό QR του PC.",
      "rm.scanNo": "Η κάμερα δεν άνοιξε. Γράψε καλύτερα τον κωδικό.", "rm.scanBad": "Αυτό το QR δεν είναι του Studio.",
      "rp.pads": "Pads", "rp.keys": "Πλήκτρα", "rp.open": "Παίξε το {name}", "rp.title": "Παίξε: {name}", "rp.hint": "Παίζει το όργανο NULL του καναλιού στον υπολογιστή. Σε ένα pad, όσο πιο ψηλά πατάς τόσο πιο δυνατά. Όσο το κανάλι ηχογραφεί MIDI, ό,τι παίζεις γράφεται.", "rp.d36": "Μπότα", "rp.d37": "Rim", "rp.d38": "Ταμπούρο", "rp.d39": "Παλαμάκια", "rp.d40": "Ταμπούρο 2", "rp.d41": "Χαμηλό τομ", "rp.d42": "Κλειστό hi-hat", "rp.d43": "Χαμηλό τομ 2", "rp.d44": "Hi-hat πεντάλ", "rp.d45": "Μεσαίο τομ", "rp.d46": "Ανοιχτό hi-hat", "rp.d47": "Μεσαίο τομ 2", "rp.d48": "Ψηλό τομ", "rp.d49": "Crash", "rp.d50": "Ψηλό τομ 2", "rp.d51": "Ride",
      "rm.badge.direct": "Απευθείας", "rm.badge.relay": "Μέσω internet", "rm.badge.lost": "Επανασύνδεση…",
      "rm.noProject": "Κανένα ανοιχτό έργο στο PC", "rm.empty": "Το έργο στο PC δεν έχει ακόμη κανάλια.", "rm.fxOn": "ενεργό", "rm.fxOff": "παρακάμπτεται",
      "rm.pos": "Θέση στο τραγούδι", "rm.privacy": "Η σύνδεση κρυπτογραφείται με αυτόν τον κωδικό και το relay του orOS απλώς τη μεταφέρει. Το Studio σε ρωτά εδώ πριν το χειριστεί οποιαδήποτε συσκευή.",
      "rm.fxFile": "Τα αρχεία των εφέ επιλέγονται στο PC.", "rm.ask": "Μια συσκευή ({dev}) θέλει να χειριστεί το Studio. Επίτρεψέ το μόνο αν είναι δική σου.", "rm.allow": "Επιτρέπεται", "rm.deny": "Όχι", "rm.waitOk": "Βρέθηκε το Studio. Πάτα «Επιτρέπεται» στο PC…", "rm.denied": "Το PC δεν επέτρεψε αυτή τη συσκευή. Ζήτα νέο κωδικό.",
      "fx.n": "{n} εφέ", "fx.n1": "1 εφέ",
      "toast.tooBig20": "Το {name} είναι μεγαλύτερο από 20 MB", "toast.noFx": "Αυτός ο browser δεν μπορεί να παίξει τα εφέ",
      "fx.key": "Είσοδος κλειδιού (sidechain)", "fx.keyNone": "Καμία",
      "fx.par": "Παράλληλα με το προηγούμενο εφέ", "fx.parHint": "Τρέχει δίπλα στο εφέ από πάνω: ακούνε τον ίδιο ήχο και οι έξοδοί τους προστίθενται.",
      "fx.km": "Η στάθμη του κλειδιού κινεί", "fx.kmAlso": "Η στάθμη του κλειδιού κινεί επίσης", "fx.kmNone": "Τίποτα",
      "fx.kmHint": "Αυτό το εφέ δεν έχει δική του είσοδο κλειδιού: διάλεξε ένα χειριστήριο και η στάθμη του καναλιού-κλειδιού το κινεί, π.χ. μια ένταση που χαμηλώνει όταν παίζει το kick.",
      "fx.kmDepth": "Βάθος", "fx.kmAttack": "Attack", "fx.kmRelease": "Release",
      "fx.keyHint": "Το εφέ ακούει εκείνο το κανάλι, μετά τα εφέ του και πριν από τον fader του, οπότε και ένα κανάλι σε σίγαση κάνει για κλειδί.",
      "sec.format": "Μορφή", "fmt.wav": "WAV", "fmt.flac": "FLAC", "fmt.mp3": "MP3", "fmt.opus": "Opus (OGG)", "sec.kbps": "Ρυθμός bit", "kbps": "{n} kbit/s",
      "export.encoding": "Κωδικοποίηση… {n}%", "export.part": "Μίξη κομματιού {i} από {n}…", "export.opusLong": "Το Opus φτιάχνεται για μίξεις έως μία ώρα. Για μεγαλύτερη διάλεξε MP3 ή WAV.", "export.noOpus": "Αυτός ο browser δεν φτιάχνει αρχεία Opus. Το Chrome, το Edge και το Firefox φτιάχνουν.",
      "export.opusRate": "Τα αρχεία Opus είναι πάντα 48 kHz.", "export.mp3Hint": "Από 192 kbit/s και πάνω η μίξη μένει κοντά στο WAV. Για ομιλία αρκούν 64–96 kbit/s.", "export.flacHint": "Το FLAC κρατά κάθε δείγμα του WAV, σε περίπου το μισό μέγεθος. Τα 16 bit αρκούν για ακρόαση· τα 24 bit για περαιτέρω μίξη.", "export.flacLong": "Το FLAC εδώ φτιάχνεται για μίξεις έως μία ώρα. Διάλεξε WAV ή MP3 για μεγαλύτερη.",
      "toast.exportFail": "Η εξαγωγή δεν ολοκληρώθηκε",
      "toast.lateFail": "Αυτό το κομμάτι του Studio δεν φόρτωσε. Έλεγξε τη σύνδεση και δοκίμασε ξανά",
      "ld.title": "Ένταση", "ld.open": "Ένταση…", "ld.m": "Στιγμιαία", "ld.s": "Σύντομη", "ld.i": "Συνολική", "ld.lra": "Εύρος", "ld.tp": "Πραγματική κορυφή",
      "ld.hint": "Μετριέται όπως ακούει ο ακροατής το master, κατά EBU R128. Οι ζωντανές τιμές μετράνε όσο παίζει το τραγούδι.",
      "ld.target": "Στόχος", "ld.reset": "Μηδενισμός", "ld.song": "Μέτρηση τραγουδιού", "ld.file": "Μέτρηση αρχείου…",
      "ld.busy": "Μέτρηση… {n}%", "ld.mixing": "Γίνεται η μίξη του τραγουδιού…", "ld.fail": "Δεν ήταν δυνατή η μέτρηση.", "ld.empty": "Δεν υπάρχει ακόμη κάτι για μέτρηση.",
      "ld.colSong": "Αυτό το τραγούδι", "ld.colFile": "{name}", "ld.colRef": "Αναφορά",
      "ld.r.i": "Συνολική (LUFS)", "ld.r.lra": "Εύρος (LU)", "ld.r.smax": "Πιο δυνατά 3 s (LUFS)", "ld.r.tp": "Πραγματική κορυφή (dBTP)", "ld.r.sp": "Κορυφή δείγματος (dBFS)",
      "ld.r.rms": "RMS (dBFS)", "ld.r.floor": "Θόρυβος βάθους (dBFS)", "ld.r.dur": "Διάρκεια",
      "ld.t.spotify": "Spotify (-14 LUFS)", "ld.t.apple": "Apple Music (-16 LUFS)", "ld.t.youtube": "YouTube (-14 LUFS)", "ld.t.podcast": "Podcast (-16 LUFS)",
      "ld.t.ebu": "Εκπομπή, EBU R128 (-23 LUFS)", "ld.t.acx": "Ηχητικό βιβλίο: ACX (Audible)", "ld.t.storytel": "Ηχητικό βιβλίο: Storytel", "ld.t.custom": "Δικός σου: LUFS και true peak που ορίζεις", "ld.customName": "ο στόχος σου", "ld.cI": "Ένταση-στόχος (LUFS)", "ld.cTp": "Όριο true peak (dBTP)", "ld.v.cNone": "Παίξε ή μέτρησε το τραγούδι για να δεις πόσο απέχει από τα {to} LUFS.", "ld.v.cDown": "Είναι {n} dB πιο δυνατό από τον στόχο σου.", "ld.v.cUp": "Είναι {n} dB πιο σιγανό από τον στόχο σου.", "ld.v.cSame": "Είναι στον στόχο σου.", "ld.match": "Ταίριαξε στον στόχο", "ld.matchStop": "Διακοπή", "ld.matchNo": "Άκυρο", "ld.matchAddYes": "Πρόσθεσε και ταίριαξε", "ld.matchAdd": "Το master δεν έχει ενεργό NULL Maximizer. Να προστεθεί ένας στο τέλος του master (Ceiling {c} dBTP, True Peak ενεργό) και να γίνει το ταίριασμα;", "ld.matchPass": "Πέρασμα {n} από {m}:", "ld.matchDone": "Ταίριαξε σε {n} περάσματα: {i} LUFS, true peak {tp} dBTP. Input Gain του Maximizer {g0} → {g1} dB. Η Αναίρεση τα γυρίζει όλα πίσω.", "ld.matchDone1": "Ταίριαξε με 1 πέρασμα: {i} LUFS, true peak {tp} dBTP. Input Gain του Maximizer {g0} → {g1} dB. Η Αναίρεση τα γυρίζει όλα πίσω.", "ld.matchNear": "Μετά από {n} περάσματα: {i} LUFS (στόχος {to}), true peak {tp} dBTP. Input Gain του Maximizer {g0} → {g1} dB. Πάτα ξανά Ταίριαξε για να συνεχίσει.", "ld.matchHi": "Το Input Gain είναι στα +12 dB: το τραγούδι φτάνει τα {i} LUFS. Ανέβασε τα κανάλια ή το master και ταίριαξε ξανά.", "ld.matchLo": "Το Input Gain είναι στα -12 dB: το τραγούδι είναι ακόμη στα {i} LUFS. Χαμήλωσε τα κανάλια ή το master και ταίριαξε ξανά.", "ld.matchFull": "Η αλυσίδα του master είναι γεμάτη: βγάλε ένα εφέ για να χωρέσει ένας NULL Maximizer.", "ld.matchStopped": "Διακόπηκε: ο Maximizer είναι όπως ήταν.", "ld.matchFail": "Αυτό δεν έγινε: ο Maximizer είναι όπως ήταν.", "ld.matchRpp": "Αυτό το τραγούδι είναι έργο του REAPER: πρόσθεσε πρώτα τον NULL Maximizer στο τέλος του master στο REAPER και ταίριαξε εδώ (ένα νέο εφέ θα έμενε μόνο στο Studio).",
      "ld.v.down": "Το {p} θα το παίξει {n} dB πιο σιγά.", "ld.v.up": "Το {p} θα το παίξει {n} dB πιο δυνατά.", "ld.v.same": "Το {p} θα το παίξει όπως είναι.",
      "ld.v.peak": "Η πραγματική κορυφή περνά τα {n} dBTP: μπορεί να παραμορφωθεί όταν το κωδικοποιήσει η υπηρεσία.", "ld.v.none": "Παίξε ή μέτρησε το τραγούδι για να δεις πώς θα το παίξει το {p}.",
      "ld.v.spec": "Μέτρησε το τραγούδι για να το ελέγξεις με τις απαιτήσεις του {p}.", "ld.v.specOk": "Όλοι οι έλεγχοι του {p} περνούν.", "ld.v.specBad": "{n} από τους ελέγχους του {p} δεν περνούν ακόμη.", "ld.v.specBad1": "1 από τους ελέγχους του {p} δεν περνά ακόμη.",
      "ld.c.rms": "RMS {v} dBFS (χρειάζεται {lo} έως {hi})", "ld.c.peak": "Κορυφή {v} dB (το πολύ {hi})", "ld.c.floor": "Θόρυβος βάθους {v} dBFS (το πολύ {hi})",
      "ld.c.head": "Room tone στην αρχή {v} s ({lo} έως {hi} s)", "ld.c.tail": "Room tone στο τέλος {v} s ({lo} έως {hi} s)",
      "ld.c.zero": "Ψηφιακή σιωπή {v} s (βάλε room tone στη θέση της)", "ld.c.dur": "Διάρκεια {v} λεπτά (το πολύ {hi})", "ld.c.clip": "Δείγματα με clipping: {v}",
      "ld.c.gain": "Για RMS {to} dBFS χρειάζεται {g} dB.", "ld.c.limit": "Τότε οι κορυφές του θα περνούσαν τα {hi} dB, άρα πρέπει να τις πιάσει ένας limiter.",
      "ld.c.noisy": "Ο θόρυβος βάθους θα ανέβαινε στα {f} dBFS: μείωσε πρώτα τον θόρυβο.",
      "ld.ref": "Κομμάτι αναφοράς", "ld.refHint": "Σύγκρινε με ένα τραγούδι που σου αρέσει: οι τιμές του μπαίνουν δίπλα στις δικές σου και παίζει στην ένταση του τραγουδιού σου, ώστε να ακούς μόνο τη διαφορά στον ήχο.",
      "ld.refPick": "Επιλογή αναφοράς…", "ld.refPlay": "Παίξε το στην ένταση του τραγουδιού", "ld.refStop": "Σταμάτα την αναφορά", "ld.refDrop": "Αφαίρεση",
      "ld.refNoMatch": "Μέτρησε πρώτα το τραγούδι, για να παίξει η αναφορά στην ένταση του.", "ld.refGain": "Η αναφορά παίζει {n} dB {dir}.", "ld.louder": "πιο δυνατά", "ld.quieter": "πιο σιγά",
      "bk.deliver": "Έλεγχος και παράδοση", "bk.aac": "M4B για το βιβλίο", "bk.aacN": "{n} kbit/s AAC, mono, 44,1 kHz", "bk.m4b": "Ένα M4B με κεφάλαια", "bk.m4bMixing": "Μίξη {i} από {n}: {name}…", "bk.m4bEncoding": "Κωδικοποίηση {i} από {n}: {name}", "bk.m4bEmpty": "Όλα τα μέρη είναι άδεια: δεν υπάρχει τίποτα για εξαγωγή.", "bk.m4bDone": "Το αρχείο {name} είναι στο {path} στον δίσκο του orOS: {d}, {n} κεφάλαια.", "bk.dur": "Γράψε τη διάρκεια στο Publishing ({n} λεπ.)", "bk.durSame": "Το Publishing έχει αυτή τη διάρκεια ({n} λεπ.)", "bk.check": "Έλεγχος όλων", "bk.checking": "Έλεγχος {i} από {n}: {name}…", "bk.norm": "Κανονικοποίηση όλων", "bk.norming": "Κανονικοποίηση {i} από {n}: {name}…", "bk.normDone": "Όλα τα μέρη είναι σε RMS -20 dBFS, με τις κορυφές κρατημένες στα -3,5 dB", "bk.normHint": "Η κανονικοποίηση βάζει ένα κέρδος και τον NULL Limiter (true peak, -3,5 dB) στο τέλος της αλυσίδας master κάθε μέρους. Οι ηχογραφήσεις μένουν όπως είναι, και η Αφαίρεση κανονικοποίησης τα βγάζει πάλι.", "bk.unnorm": "Αφαίρεση κανονικοποίησης", "bk.sample": "Το loop αυτού του κεφαλαίου ως δείγμα", "bk.sampleSet": "Δείγμα: {name}, {a} έως {b}", "bk.sampleNone": "Δεν υπάρχει ακόμη δείγμα: βάλε ένα loop 1 έως 5 λεπτών σε ένα κεφάλαιο και πάτα το κουμπί.", "bk.sampleBad": "Βάλε πρώτα ένα loop 1 έως 5 λεπτών σε ένα κεφάλαιο αυτού του βιβλίου.", "bk.kbps": "MP3 για το βιβλίο", "bk.kbpsN": "{n} kbit/s CBR, mono, 44,1 kHz", "bk.export": "Εξαγωγή βιβλίου", "bk.exporting": "Εξαγωγή {i} από {n}: {name}…", "bk.exported": "{n} αρχεία είναι στο {path} στον δίσκο του orOS, μαζί με το report.txt.", "bk.exportDone": "Το βιβλίο εξήχθη", "bk.emptyPart": "Το {name} είναι άδειο: έμεινε έξω.", "bk.noCover": "Χωρίς εξώφυλλο: σύνδεσε το βιβλίο με έναν τίτλο του Publishing που έχει εξώφυλλο.", "bk.missing": "Κάποιοι ήχοι του «{name}» δεν είναι ακόμη σε αυτή τη συσκευή.", "bk.fullFx": "Η αλυσίδα master του «{name}» είναι γεμάτη.", "bk.failPart": "Η μίξη του «{name}» δεν έγινε.", "bk.st.ok": "{spec}: περνά", "bk.st.bad": "{spec}: {n} έλεγχοι δεν περνούν", "bk.st.bad1": "{spec}: 1 έλεγχος δεν περνά", "bk.st.old": "άλλαξε μετά τον έλεγχο", "bk.sumOk": "Όλα τα μέρη περνούν το {spec}.", "bk.sumBad": "{n} μέρη δεν περνούν ακόμη το {spec}. Άνοιξε ένα και το παράθυρο Ένταση δείχνει τι να διορθώσεις.", "bk.sumBad1": "1 μέρος δεν περνά ακόμη το {spec}. Άνοιξέ το και το παράθυρο Ένταση δείχνει τι να διορθώσεις.", "ld.go": "Πήγαινε εκεί",
      "bk.view": "Εμφάνιση", "bk.songs": "Τραγούδια", "bk.books": "Βιβλία", "bk.new": "Νέο βιβλίο", "bk.all": "Όλα τα βιβλία", "bk.empty": "Δεν υπάρχουν ακόμη βιβλία. Ένα βιβλίο είναι μια σειρά κεφαλαίων, το καθένα δικό του έργο, με εισαγωγή και κλείσιμο.", "bk.nameAsk": "Όνομα του βιβλίου", "bk.rename": "Μετονομασία", "bk.desc": "{n} κεφάλαια · {t} · {spec}", "bk.pub": "Τίτλος στο Publishing", "bk.pubNone": "Κανένας (συμπλήρωσε παρακάτω)", "bk.pubInfo": "Συγγραφέας: {a} · Αφηγητής: {n} · ISBN ηχητικού βιβλίου: {isbn}", "bk.pubMissing": "Αυτός ο τίτλος δεν υπάρχει πια στο Publishing.", "bk.author": "Συγγραφέας", "bk.narrator": "Αφηγητής", "bk.spec": "Προδιαγραφές", "bk.spec.acx": "ACX (Audible)", "bk.spec.storytel": "Storytel", "bk.parts": "Κεφάλαια", "bk.open": "Εισαγωγή", "bk.close": "Κλείσιμο", "bk.chapterN": "Κεφάλαιο {n}", "bk.addCh": "Νέο κεφάλαιο", "bk.partDesc": "{k} · {t}", "bk.k.open": "Εισαγωγή", "bk.k.close": "Κλείσιμο", "bk.k.chapter": "Κεφάλαιο {n}", "bk.up": "Πάνω", "bk.down": "Κάτω", "bk.delCh": "Διαγραφή", "bk.openPart": "Άνοιγμα", "bk.rt": "Room tone", "bk.rtHint": "Ηχογράφησε περίπου 30 δευτερόλεπτα το ήσυχο δωμάτιο με το ίδιο μικρόφωνο και τις ίδιες ρυθμίσεις, επίλεξε εκείνο το clip και πάτα το κουμπί από κάτω. Τα κενά ανάμεσα στις λήψεις γεμίζουν μετά με αυτό, γιατί η ACX απορρίπτει την ψηφιακή σιωπή.", "bk.rtUse": "Το επιλεγμένο clip ως room tone", "bk.rtNone": "Δεν υπάρχει ακόμη room tone.", "bk.rtOk": "Room tone {d} s, θόρυβος βάθους {f} dBFS: το δωμάτιο είναι αρκετά ήσυχο.", "bk.rtBad": "Room tone {d} s, θόρυβος βάθους {f} dBFS: πάνω από -60 dBFS, άρα οι ηχογραφήσεις θα έχουν πολύ θόρυβο. Κάνε πιο ήσυχο το δωμάτιο ή δοκίμασε το NULL Noise Reduction ή το Gate.", "bk.rtShort": "Επίλεξε πρώτα ένα clip ήχου τουλάχιστον 5 δευτερολέπτων.", "bk.rtSaved": "Το room tone αποθηκεύτηκε", "bk.fill": "Γέμισμα κενών στο «{name}»", "bk.fillNone": "Γέμισμα κενών ενός κεφαλαίου", "bk.filled": "{n} κενά γέμισαν με room tone", "bk.noGaps": "Δεν υπάρχουν κενά για γέμισμα", "bk.notChapter": "Άνοιξε πρώτα ένα κεφάλαιο αυτού του βιβλίου.", "bk.needRt": "Διάλεξε πρώτα το room tone.", "bk.rtTrack": "Room tone", "bk.voice": "Φωνή", "bk.del": "Διαγραφή βιβλίου", "bk.deleted": "Το βιβλίο διαγράφηκε", "bk.maxBooks": "Έχεις {n} βιβλία, δεν χωράνε άλλα", "bk.maxCh": "Τα βιβλία χωράνε έως {n} κεφάλαια συνολικά", "bk.flac": "Αποθήκευση λήψης (FLAC)… {n}%", "bk.sub": "{book} · {part}", "bk.fail": "Αυτό δεν έγινε",
      "btn.toMusic": "Στη Μουσική", "btn.sendApp": "Στείλε σε εφαρμογή…", "btn.toLyrics": "Συγχρονισμός στίχων", "toast.toMusic": "Μπήκε στη Μουσική", "toast.toMusicFail": "Δεν μπόρεσε να μπει στη Μουσική",
      "btn.ringtone": "Κάνε το ήχο κλήσης", "toast.ringNoNotes": "Ο Ήχος κλήσης χρειάζεται νότες: πρόσθεσε ένα κανάλι οργάνου.",
      "au.btn": "A", "au.show": "Αυτοματισμός", "au.title": "Αυτοματισμός: {name}", "au.param": "Παράμετρος",
      "au.vol": "Ένταση", "au.pan": "Pan", "au.on": "Λωρίδα ενεργή", "au.delPt": "Διαγραφή σημείου", "au.clear": "Καθαρισμός λωρίδας",
      "au.hint": "Πάτα ή κάνε κλικ για να προσθέσεις σημείο", "au.pt": "Σημείο στο {t}: {v}", "au.lane": "Αυτοματισμός: {name}",
      "au.cleared": "Η λωρίδα καθαρίστηκε", "au.max": "Ένα κανάλι έχει έως {n} λωρίδες", "au.maxPts": "Μια λωρίδα έχει έως {n} σημεία",
      "au.auto": "με αυτοματισμό", "au.used": "{name} (έχει σημεία)",
      "btn.keys": "Πληκτρολόγιο", "kb.connect": "Σύνδεση πληκτρολογίου MIDI", "kb.none": "Δεν είναι συνδεδεμένο πληκτρολόγιο MIDI. Σύνδεσε ένα ή παίξε τα πλήκτρα παρακάτω.",
      "kb.inputs": "MIDI: {names}", "kb.noMidi": "Αυτός ο browser δεν έχει Web MIDI (το Chrome και το Edge έχουν). Τα πλήκτρα παρακάτω παίζουν κανονικά.",
      "kb.denied": "Το MIDI δεν επιτράπηκε. Τα πλήκτρα παρακάτω παίζουν κανονικά.", "kb.sound": "Ήχος", "kb.vol": "Ένταση συνθεσάιζερ",
      "kb.octDown": "Μία οκτάβα κάτω", "kb.octUp": "Μία οκτάβα πάνω", "kb.keys": "Πλήκτρα πιάνου", "kb.oct": "Οκτάβα {n}",
      "kb.rec": "Σε κανάλι οργάνου, η ηχογράφηση γράφει τις νότες που παίζεις σε ένα κλιπ MIDI. Σε κανάλι ήχου, όσο είναι ανοιχτό αυτό το πάνελ, γράφει το συνθεσάιζερ ως ήχο.",
      "snd.piano": "Πιάνο", "snd.epiano": "Ηλεκτρικό πιάνο", "snd.organ": "Όργανο", "snd.strings": "Έγχορδα", "snd.lead": "Συνθεσάιζερ lead", "snd.bass": "Μπάσο",
      "snd.drums": "Ντραμς",
      "toast.recSynth": "Ηχογραφείται το συνθεσάιζερ στο {name}",
      "tk.title": "Προσθήκη καναλιού", "tk.audio": "Κανάλι ήχου", "tk.audioHint": "Για ηχογραφήσεις και αρχεία ήχου.",
      "tk.inst": "Κανάλι οργάνου", "tk.instHint": "Νότες που διορθώνεις, παιγμένες από ένα ενσωματωμένο όργανο.", "tk.loops": "Περιήγηση στα loops",
      "mi.inst": "Όργανο", "mi.track": "Κανάλι οργάνου: {inst}", "mi.newClip": "Νέο κλιπ", "mi.editNotes": "Επεξεργασία νοτών",
      "mi.exportMidi": "Εξαγωγή MIDI", "mi.importMidi": "Εισαγωγή MIDI", "mi.clip": "Κλιπ MIDI", "mi.target": "Παίζει το {name}",
      "fs.title": "Ελεύθεροι ήχοι", "fs.hint": "Μεμονωμένοι ήχοι (τύμπανα, πιατίνια, μικρά κρουστά) από το VSCO 2 CE, CC0: ελεύθεροι για κάθε χρήση, χωρίς αναφορά. Πρόσθεσε έναν και γίνεται κλιπ ήχου στη θέση αναπαραγωγής.",
      "fs.play": "Άκουσε", "fs.stop": "Διακοπή", "fs.add": "Προσθήκη", "fs.loading": "Φόρτωση της λίστας…", "fs.none": "Δεν ήταν δυνατή η λήψη της λίστας. Δοκίμασε ξανά με σύνδεση.",
      "fs.fail": "Δεν ήταν δυνατή η λήψη του {name}.",
      "br.btn": "Plugin σε αυτόν τον υπολογιστή", "br.title": "Τα plugins σου (VST3, CLAP)", "br.offHint": "Το orOS Bridge είναι ένα μικρό δωρεάν πρόγραμμα για Windows και Linux που επιτρέπει στο Studio να χρησιμοποιεί τα VST3 και CLAP plugins αυτού του υπολογιστή, και όσα έχεις αγοράσει. Εγκατάστησέ το, άνοιξέ το και πάτησε Σύνδεση.", "br.get": "Κατέβασε το orOS Bridge", "br.connect": "Σύνδεση", "br.connecting": "Σύνδεση με το orOS Bridge…", "br.pairHint": "Το orOS Bridge δείχνει τώρα έναν εξαψήφιο κωδικό. Πληκτρολόγησέ τον εδώ μία φορά· αυτός ο browser θυμάται τη σύζευξη.", "br.code": "Κωδικός από το orOS Bridge", "br.pair": "Σύζευξη", "br.badCode": "Λάθος κωδικός. Το orOS Bridge δείχνει νέο.", "br.plugin": "Plugin", "br.instruments": "Όργανα (παίζουν τις νότες)", "br.effects": "Εφέ (επεξεργάζονται τον ήχο)", "br.scan": "Αναζήτηση plugins", "br.scanning": "Αναζήτηση plugins… μπορεί να πάρει ένα λεπτό.", "br.none": "Δεν βρέθηκαν plugins. Εγκατάστησε VST3 ή CLAP plugins στους συνηθισμένους φακέλους και πάτησε Αναζήτηση plugins.", "br.window": "Δείξε το παράθυρό του", "br.freeze": "Πάγωμα σε ήχο", "br.hint": "Ρύθμισε τον ήχο στο παράθυρο του plugin και πάτησε Πάγωμα: το κανάλι παίζει μέσα από το plugin σε νέο κανάλι ήχου και το αρχικό σιγάζει.", "br.again": "Παγωμένο μέσα από το {name}. Πάγωσέ το ξανά για να αντικατασταθεί ο ήχος με τον τωρινό ήχο του plugin.", "br.opening": "Άνοιγμα του {name}…", "br.rendering": "Απόδοση μέσα από το plugin… {n}%", "br.done": "Παγώθηκε: {name}", "br.fail": "Το plugin δεν μπόρεσε να αποδώσει τον ήχο. Δεν άλλαξε τίποτα.", "br.lost": "Το orOS Bridge έκλεισε. Άνοιξέ το ξανά και πάτησε Σύνδεση.", "br.nx": "Ένα κανάλι με όργανο NULL δεν μπορεί ακόμη να περάσει από plugin.", "br.empty": "Αυτό το κανάλι δεν έχει τίποτα να παίξει.", "br.gone": "Το κανάλι από το οποίο παγώθηκε αυτό έχει διαγραφεί.",
      "smp.group": "{cat} (λήψη)", "smp.cat.Keys": "Πλήκτρα", "smp.cat.Strings": "Έγχορδα", "smp.cat.Woodwinds": "Ξύλινα πνευστά",
      "smp.cat.Brass": "Χάλκινα πνευστά", "smp.cat.Percussion": "Κρουστά", "smp.loading": "Λήψη: {name}…", "smp.step": "Λήψη {name}: {n} από {total}",
      "smp.ready": "Το {name} είναι έτοιμο", "smp.fail": "Δεν ήταν δυνατή η λήψη του {name}. Παίζει ο ενσωματωμένος ήχος μέχρι να γίνει.",
      "smp.exportFail": "Δεν ήταν δυνατή η λήψη ενός οργάνου, οπότε το τραγούδι δεν εξήχθη. Δοκίμασε ξανά με σύνδεση.",
      "smp.credit": "{name} (όργανο)",
      "smp.import": "Εισαγωγή οργάνου SFZ", "smp.list": "Όργανα σε αυτή τη συσκευή", "smp.mine": "Εισηγμένα",
      "smp.listHint": "Τα όργανα που κατέβηκαν μένουν σε αυτή τη συσκευή για χρήση χωρίς σύνδεση. Αφαίρεσε ένα για να ελευθερώσεις χώρο: θα ξανακατέβει όταν το χρειαστεί ένα κανάλι.",
      "smp.none": "Δεν έχει κατέβει ακόμη κανένα όργανο.", "smp.remove": "Αφαίρεση", "smp.removed": "Το {name} αφαιρέθηκε από αυτή τη συσκευή",
      "smp.size": "{mb} MB", "smp.imported": "Εισαγωγή {name}: {n} δείγματα", "smp.skipped": "Παραλείφθηκαν, δεν βρέθηκαν ή δεν διαβάστηκαν: {n}",
      "smp.noSfz": "Διάλεξε έναν φάκελο (ή αρχεία) με ένα αρχείο .sfz και τα δείγματά του.", "smp.bad": "Αυτό το .sfz δεν έχει δείγμα που μπορεί να παίξει το Studio.",
      "smp.tooBig": "Αυτό το όργανο είναι μεγαλύτερο από {mb} MB.", "smp.noDisk": "Η εισαγωγή οργάνου χρειάζεται τον δίσκο του orOS (άνοιξε το Studio μέσα στο orOS).",
      "smp.importing": "Εισαγωγή {name}…", "smp.importFail": "Δεν ήταν δυνατή η εισαγωγή του οργάνου.", "smp.userNote": "Τα εισηγμένα όργανα είναι στον δίσκο του orOS, στο Studio/instruments, και συγχρονίζονται όπως τα αρχεία ήχου σου.",
      "mi.recMidi": "Ηχογραφούνται νότες στο {name}", "mi.recSaved": "Γράφτηκαν {n} νότες στο {name}",
      "mi.imported": "Εισήχθησαν {n} νότες από το {name}", "mi.badMidi": "Το {name} δεν είναι αρχείο MIDI που διαβάζει το Studio",
      "mi.noNotes": "Το {name} δεν έχει νότες", "mi.notesN": "{n} νότες", "mi.dbl": "Διπλό κλικ ή διπλό πάτημα σε κενό σημείο για νέο κλιπ",
      "pr.title": "Νότες: {name}", "pr.draw": "Σχεδίαση", "pr.select": "Επιλογή", "pr.tool": "Εργαλείο", "pr.grid": "Πλέγμα",
      "pr.g4": "1/4", "pr.g8": "1/8", "pr.g16": "1/16", "pr.g32": "1/32", "pr.g8t": "1/8 τρίηχο", "pr.g16t": "1/16 τρίηχο", "pr.goff": "Ελεύθερα",
      "pr.quant": "Κβαντισμός", "pr.vel": "Δυναμική", "pr.copy": "Αντιγραφή", "pr.paste": "Επικόλληση", "pr.del": "Διαγραφή νοτών", "pr.all": "Επιλογή όλων",
      "pr.import": "Εισαγωγή MIDI", "pr.export": "Εξαγωγή MIDI", "pr.keys": "Τονικά ύψη", "pr.area": "Νότες", "pr.velLane": "Δυναμική",
      "pr.note": "{name}, μέτρο {bar} χτύπος {beat}, {len} χτύποι, δυναμική {v}", "pr.nSel": "{n} επιλεγμένες", "pr.nNotes": "{n} νότες",
      "pr.deleted": "Διαγράφηκαν {n} νότες", "pr.copied": "Αντιγράφηκαν {n} νότες", "pr.noSel": "Επίλεξε πρώτα νότες", "pr.nothing": "Αντίγραψε πρώτα νότες",
      "pr.max": "Ένα κλιπ έχει έως {n} νότες", "pr.quantized": "Κβαντίστηκαν {n} νότες", "pr.play": "Αναπαραγωγή από το κλιπ",
      // STUDIO-DAW D5: ο επεξεργαστής MIDI
      "pr.erase": "Σβήσιμο", "pr.splitT": "Κόψιμο", "pr.dock": "Κάτω από τα κανάλια", "pr.more": "Περισσότερα εργαλεία",
      "pr.qs": "Ένταση %", "pr.sw": "Swing %", "pr.hum": "Ανθρώπινο παίξιμο", "pr.feel": "Αίσθηση", "pr.feel.tight": "Σφιχτό", "pr.feel.medium": "Μέτριο", "pr.feel.loose": "Χαλαρό", "pr.feel.lofi": "Lo-fi", "pr.feel.laiko": "Λαϊκό", "pr.leg": "Legato", "pr.glue": "Ένωση",
      "pr.tr": "Μεταφορά τόνου", "pr.tdn12": "−8ve", "pr.tdn": "−1", "pr.tup": "+1", "pr.tup12": "+8ve",
      "pr.tdn12L": "Μια οκτάβα κάτω", "pr.tdnL": "Ένα ημιτόνιο κάτω", "pr.tupL": "Ένα ημιτόνιο πάνω", "pr.tup12L": "Μια οκτάβα πάνω",
      "pr.key": "Τονικότητα", "pr.scale": "Κλίμακα", "pr.scOff": "Χωρίς κλίμακα", "pr.fit": "Μέσα στην κλίμακα",
      "pr.sc.major": "Ματζόρε", "pr.sc.minor": "Μινόρε", "pr.sc.harm": "Αρμονικό μινόρε", "pr.sc.dorian": "Δώριος",
      "pr.sc.mixo": "Μιξολύδιος", "pr.sc.penta": "Πεντατονική", "pr.sc.mpenta": "Μινόρε πεντατονική", "pr.sc.blues": "Μπλουζ",
      "pr.ghost": "Άλλες νότες", "pr.gh.off": "Κρυφές", "pr.gh.track": "Αυτό το κανάλι", "pr.gh.all": "Όλα τα κανάλια",
      "pr.chords": "Συγχορδίες", "pr.step": "Βήμα-βήμα", "pr.lane": "Λωρίδα κάτω από τις νότες",
      "pr.l.mod": "Mod wheel (CC 1)", "pr.l.vol": "Ένταση (CC 7)", "pr.l.pan": "Pan (CC 10)", "pr.l.expr": "Expression (CC 11)",
      "pr.l.sus": "Πεντάλ (CC 64)", "pr.l.bend": "Pitch bend", "pr.l.prog": "Αλλαγή προγράμματος", "pr.l.other": "Άλλοι controllers",
      "pr.humanized": "{n} νότες με ανθρώπινο παίξιμο", "pr.legato": "Legato", "pr.glued": "Οι νότες ενώθηκαν", "pr.noGlue": "Διάλεξε δύο ή περισσότερες νότες ίδιου τόνου για ένωση",
      "pr.transposed": "Μεταφορά {n}", "pr.fitted": "Οι νότες μπήκαν στην κλίμακα", "pr.split": "Η νότα κόπηκε",
      "pr.stepOn": "Βήμα-βήμα: παίξε νότες σε πληκτρολόγιο MIDI ή στα πλήκτρα της οθόνης· τα βέλη μετακινούν το βήμα",
      "pr.hint": "Σχεδίαση: πάτα ή κάνε κλικ για νέα νότα, σύρε το δεξί της άκρο για να τη μακρύνεις. Επιλογή: σύρε ένα πλαίσιο ή πάτα νότες. Σύρε νότες για να τις μετακινήσεις· διπλό κλικ σε μία τη διαγράφει. Σβήσιμο: σύρε πάνω από νότες. Κόψιμο: κλικ στη νότα εκεί που θα σπάσει. Πλήκτρα: E σβήσιμο, X κόψιμο, G ένωση, L legato, H ανθρώπινο παίξιμο, I βήμα-βήμα.",
      "lp.btn": "Loops", "lp.title": "Loops", "lp.genre": "Στιλ", "lp.allGenres": "Όλα τα στιλ", "lp.tempo": "Τέμπο", "lp.anyTempo": "Οποιοδήποτε τέμπο",
      "lp.slow": "Αργό (κάτω από 90)", "lp.mid": "Μέτριο (90–119)", "lp.fast": "Γρήγορο (120 και πάνω)", "lp.all": "Όλα", "lp.kind": "Είδος",
      "lp.kdrums": "Ντραμς", "lp.kbass": "Μπάσο", "lp.kkeys": "Πλήκτρα",
      "lp.gpop": "Pop", "lp.grock": "Rock", "lp.ghiphop": "Hip hop", "lp.ghouse": "House", "lp.gfunk": "Funk", "lp.glofi": "Lo-fi", "lp.glatin": "Latin", "lp.gballad": "Μπαλάντα",
      "lp.name": "{kind} {genre} {n}", "lp.meta": "{n} μέτρα · {bpm} BPM · {inst}", "lp.meta1": "1 μέτρο · {bpm} BPM · {inst}",
      "lp.play": "Ακρόαση", "lp.stop": "Διακοπή", "lp.add": "Προσθήκη στη θέση αναπαραγωγής", "lp.drag": "Σύρε το σε ένα κανάλι",
      "lp.hint": "Σύρε ένα loop σε ένα κανάλι ή πάτα + για να μπει στη θέση αναπαραγωγής. Τα loops παίζουν στο τέμπο του έργου.",
      "lp.none": "Κανένα loop δεν ταιριάζει.", "lp.added": "Το {name} μπήκε στο {track}",
      "dr.kick": "Μπότα", "dr.snare": "Ταμπούρο", "dr.rim": "Στεφάνι", "dr.clap": "Παλαμάκια", "dr.hat": "Hi-hat", "dr.pedal": "Hi-hat πεντάλ", "dr.ohat": "Ανοιχτό hi-hat",
      "dr.crash": "Crash", "dr.ride": "Ride", "dr.shaker": "Shaker", "dr.cow": "Κουδούνα", "dr.tom1": "Χαμηλό tom", "dr.tom2": "Μεσαίο tom", "dr.tom3": "Ψηλό tom",
      "as.done": "Ο Βοηθός άλλαξε {n} στοιχεία σε {d} έργα.", "as.done1": "Ο Βοηθός άλλαξε {n} στοιχεία στο έργο.",
      "as.done0": "Δεν χρειάστηκε καμία αλλαγή.", "as.files": "Τα αρχεία για τον Claude είναι έτοιμα: {n}.", "as.made1": "Ο Βοηθός άνοιξε ένα αρχείο ως νέο έργο: {name}.", "as.bad": "Το αίτημα του Βοηθού δεν διαβάστηκε. Δεν άλλαξε τίποτα.",
      "as.undone": "Η αλλαγή του Βοηθού αναιρέθηκε.", "as.changed": "Το έργο άλλαξε στο μεταξύ, γι' αυτό η αλλαγή του Βοηθού δεν αναιρέθηκε.",
      "as.gone": "Δεν έμεινε κάτι για αναίρεση."
    }
  };

  if (window.orosI18n) window.orosI18n.table(STRINGS, "studio", LANG);

  function t(key, params) {
    var p = STRINGS[LANG] || STRINGS.en;
    var s = p[key] !== undefined ? p[key] : (STRINGS.en[key] !== undefined ? STRINGS.en[key] : key);
    if (params) {
      Object.keys(params).forEach(function (k) {
        s = s.split("{" + k + "}").join(String(params[k]));
      });
    }
    return s;
  }
  // Decimal comma where the language writes one (Greek, German, …).
  var DEC_COMMA = (function () {
    if (!window.orosI18n) return LANG === "el";
    try { return (1.5).toLocaleString(window.orosI18n.locale(LANG)).indexOf(",") >= 0; } catch (e) { return LANG === "el"; }
  })();
  function numTxt(n, d) {
    var s = Number(n).toFixed(d);
    return DEC_COMMA ? s.replace(".", ",") : s;
  }

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function setLabel(b, label) { b.setAttribute("aria-label", label); b.title = label; }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  var ICON = {
    list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
    redo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h3"/></svg>',
    import: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></svg>',
    export: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5"/><path d="M5 21h14"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
    home: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="2.5" height="14" rx="1"/><path d="M19 5v14L9 12z"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z"/></svg>',
    pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
    stop: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>',
    rec: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="6.5"/></svg>',
    loop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 2l4 4-4 4"/><path d="M3 11V9a3 3 0 0 1 3-3h15"/><path d="M7 22l-4-4 4-4"/><path d="M21 13v2a3 3 0 0 1-3 3H3"/></svg>',
    zin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6M11 8v6"/></svg>',
    zout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    dots: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
    power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 3v8"/><path d="M6.3 7.5a8 8 0 1 0 11.4 0"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
    piano: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M8 4v16M12 4v16M16 4v16"/><path d="M6.5 4h3v8h-3zM14.5 4h3v8h-3z" fill="currentColor"/></svg>',
    minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12M12 6v12"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
    pencil: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l4-1L19 8l-3-3L5 16z"/><path d="M14 7l3 3"/></svg>',
    // STUDIO-DAW D5
    eraser: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 21h10"/><path d="M5.5 15.5l9-9a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L12 19H8.5z"/><path d="M9.5 11.5l5 5"/></svg>',
    scissors: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/></svg>',
    dock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 13h18"/></svg>',
    cursor: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 3l14 8-6 2-3 6z"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/></svg>',
    paste: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="14" height="16" rx="2"/><path d="M9 5V3h6v2M9 11h6M9 15h4"/></svg>',
    selall: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="2" stroke-dasharray="3 2.4"/><path d="M8 10h8M8 14h5" stroke-linecap="round"/></svg>',
    grip: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
    loops: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4v4M12 16v4M4 12h4M16 12h4"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/></svg>',
    notes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M4 7h7M9 12h9M6 17h6"/></svg>'
  };

  // BOOT MARKER
  var VER = (function () {
    var m = ((document.currentScript && document.currentScript.src) || "")
      .match(/[?&]v=([^&#]+)/);
    document.documentElement.lang = LANG;
    console.log("studio.js v" + (m ? m[1] : "?") + " boot");
    return m ? m[1] : "0";
  })();

  // ---------- 2. Storage + prefs ----------
  var data = C.emptyData();
  var prefs = null;

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) {}
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && Array.isArray(parsed.projects)) {
          data = C.mergeStudio(parsed, parsed);
          return;
        }
      } catch (e) {}
      try { localStorage.setItem(STORAGE_KEY + "-broken", raw); } catch (e) {}
      try { console.error("[orOS] studio: unreadable data copied to " + STORAGE_KEY + "-broken"); } catch (e) {}
    }
    data = C.emptyData();
  }

  var saveFailShown = false, saveTimer = null;
  var bigShown = false;
  function save() {
    clearTimeout(saveTimer); saveTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      saveFailShown = false;
      // D0: past C.MAX_BYTES it still saves (nothing is lost), and says so once
      if (!C.fitsStore(data)) { if (!bigShown) { bigShown = true; showToast(t("toast.dataBig")); } } else bigShown = false;
    } catch (e) {
      if (!saveFailShown) { saveFailShown = true; showToast(t("toast.saveFail")); }   // R30
    }
    if (window.__orosSyncApi) window.__orosSyncApi.dirty();
  }
  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, SAVE_MS);
  }
  function flush() { if (saveTimer) save(); }

  // the sound card through orOS Bridge (this device only, never synced)
  function normIo(o) {
    o = o && typeof o === "object" ? o : {};
    var str = function (v, n) { return typeof v === "string" && v.length <= n ? v : ""; };
    // fx: the plugin live on the inputs (bridge 0.5.0): which one, its level (%), whether a take records its sound
    var fx = o.fx && typeof o.fx === "object" ? o.fx : {}, gain = parseInt(fx.gain, 10);
    return { on: o.on === true, be: /^[a-z0-9]{1,20}$/.test(o.be) ? o.be : "", inp: str(o.inp, 300), out: str(o.out, 300),
             ex: o.ex === true, ch: typeof o.ch === "string" && /^(all|\d{1,2}(\+\d{1,2})?)$/.test(o.ch) ? o.ch : "1",
             fx: { id: typeof fx.id === "string" && /^(vst3|clap):[\x21-\x7e]{1,200}$/.test(fx.id) ? fx.id : "", name: str(fx.name, 80),
                   gain: isFinite(gain) ? clamp(gain, 0, 200) : 100, wet: fx.wet === true, inst: fx.inst === true, midi: str(fx.midi, 200) } };
  }
  function loadPrefs() {
    var p = null;
    try { p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null"); } catch (e) {}
    p = (p && typeof p === "object") ? p : {};
    function int(v, a, b, d) { v = parseInt(v, 10); return isFinite(v) ? clamp(v, a, b) : d; }
    prefs = {
      cur: typeof p.cur === "string" ? p.cur : "",
      zoom: ZOOMS.indexOf(p.zoom) >= 0 ? p.zoom : 40,
      snap: C.GRIDS.indexOf(p.snap) >= 0 || p.snap === "off" ? p.snap : "beat",
      // STUDIO-DAW D6: the grid N turns back on; REAPER keys; auto-crossfade; ripple
      snapOn: C.GRIDS.indexOf(p.snapOn) >= 0 ? p.snapOn : "beat",
      rk: p.rk === true,
      keys: p.keys && typeof p.keys === "object" && !Array.isArray(p.keys) ? p.keys : {},   // R2: the person's own keys (C.normKeymap on use)
      xf: p.xf !== false,
      rip: p.rip === "track" || p.rip === "all" ? p.rip : "",
      mix: p.mix === "dock" || p.mix === "full" ? p.mix : "",
      // STUDIO-DAW D3: favourite and recent effects of the browser
      fxFav: fxIds(p.fxFav, 64), fxRec: fxIds(p.fxRec, 12),
      // STUDIO-DAW D4: automation mode per track (absent = read)
      amode: idMap(p.amode, function (v) { return AMODES.indexOf(v) > 0; }),
      metro: p.metro === true,
      mvol: int(p.mvol, 0, 100, 60),
      inDev: typeof p.inDev === "string" ? p.inDev : "",
      outDev: typeof p.outDev === "string" ? p.outDev : "",
      lat: int(p.lat, 0, 300, 0),
      cin: int(p.cin, 0, 2, 0),                    // R3: bars of count-in before a recording
      punch: p.punch === true,                     // R3: record only inside the time selection (loop off)
      tenv: p.tenv === "v" || p.tenv === "p" ? p.tenv : "",   // R5: the take envelope shown on audio clips
      scrub: p.scrub === true,                     // R5: a drag on the ruler scrubs (Shift+drag: the loop range)
      views: C.normViews(p.views),                  // R7: five views (screensets) on this device
      io: normIo(p.io),
      arm: typeof p.arm === "string" ? p.arm : "",
      bits: p.bits === 16 ? 16 : 24,
      rate: p.rate === 44100 ? 44100 : 48000,
      fmt: p.fmt === "mp3" || p.fmt === "opus" || p.fmt === "flac" ? p.fmt : "wav",
      kbps: [64, 96, 112, 128, 192, 320].indexOf(p.kbps) >= 0 ? p.kbps : 192,
      okbps: [96, 128, 160, 256].indexOf(p.okbps) >= 0 ? p.okbps : 160,
      auto: idMap(p.auto, function (v) { return v === true; }),
      takes: idMap(p.takes, function (v) { return v === true; }),        // E1: take lanes shown under the track
      autoSel: idMap(p.autoSel, function (v) { return typeof v === "string" && v.length <= 40; }),
      midi: p.midi === true,
      snd: window.StudioMidi && window.StudioMidi.PRESETS[p.snd] ? p.snd : "piano",
      svol: int(p.svol, 0, 100, 80),
      oct: int(p.oct, -2, 2, 0),
      prGrid: window.StudioNotes && window.StudioNotes.GRIDS[p.prGrid] !== undefined ? p.prGrid : "1/16",
      prZoom: [12, 18, 24, 36, 48, 72, 96, 144, 192].indexOf(p.prZoom) >= 0 ? p.prZoom : 48,
      prMode: ["select", "erase", "split"].indexOf(p.prMode) >= 0 ? p.prMode : "draw",
      // STUDIO-DAW D5: the piano roll docked under the arrange, ghost notes, the lane under the notes,
      // the key and scale, quantize strength and swing (%), chord names
      prDock: p.prDock !== false,
      prGhost: p.prGhost === "off" || p.prGhost === "all" ? p.prGhost : "track",
      prLane: int(p.prLane, -1, 129, -1),
      prKey: int(p.prKey, 0, 11, 0),
      prScale: window.StudioNotes && window.StudioNotes.SCALES[p.prScale] ? p.prScale : "",
      prQs: int(p.prQs, 0, 100, 100),
      prSw: int(p.prSw, 0, 100, 0),
      prFeel: ["tight", "medium", "loose", "lofi", "laiko"].indexOf(p.prFeel) >= 0 ? p.prFeel : "medium",   // STUDIO-TH TH-3
      tuneHear: p.tuneHear === 0 ? 0 : 1,                                    // TU-HEAR: a dragged note is heard
      prChords: p.prChords !== false,
      prVel: int(p.prVel, 1, 127, 100),
      lpG: typeof p.lpG === "string" && /^[a-z]{0,12}$/.test(p.lpG) ? p.lpG : "",
      lpK: p.lpK === "drums" || p.lpK === "bass" || p.lpK === "keys" ? p.lpK : "",
      lpT: p.lpT === "slow" || p.lpT === "mid" || p.lpT === "fast" ? p.lpT : "",
      ldT: typeof p.ldT === "string" && /^[a-z]{1,12}$/.test(p.ldT) ? p.ldT : "",
      bkKbps: [192, 256, 320].indexOf(p.bkKbps) >= 0 ? p.bkKbps : 192,
      bkAac: [64, 96, 128].indexOf(p.bkAac) >= 0 ? p.bkAac : 64,
      stemParts: p.stemParts === 2 ? 2 : 4,
      lite: p.lite === true,
      pm: p.pm === true || p.pm === false ? p.pm : null,
      pkOpen: p.pkOpen === true || p.pkOpen === false ? p.pkOpen : null,   // POCKET-1: null = by the screen (touch only = open at start)
      pkMode: p.pkMode === "steps" ? "steps" : "pads",   // PHONE-1: null = by the screen (touch only = on)                        // LITE-1: light playback without asking, on this device
      a4: int(p.a4, 415, 466, 440)                  // STUDIO-DAW D7: the tuner's A4
    };
  }
  function fxIds(v, n) { return Array.isArray(v) ? v.filter(function (x) { return typeof x === "string" && C.FX_ID_RE.test(x); }).slice(0, n) : []; }
  // { trackId: value } kept for at most 64 tracks
  function idMap(o, ok) {
    var out = {};
    if (!o || typeof o !== "object") return out;
    Object.keys(o).slice(0, 64).forEach(function (k) { if (/^t[a-z0-9]{6,20}$/.test(k) && ok(o[k])) out[k] = o[k]; });
    return out;
  }
  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) {}
  }

  // ---------- 3. The open project, edits, undo ----------
  var proj = null;                 // the open project, or null (nothing made yet)
  var selClip = "";                // id of the selected clip
  var selTrack = "";               // id of the selected track (where imports go)
  var playhead = 0;                // seconds, when stopped
  var undoStack = [], redoStack = [];

  function tracks() { return proj ? C.tracksOf(data, proj.id) : []; }
  function clipsOf(tid) { return C.clipsOfTrack(data, tid); }
  function projClips() {
    if (!proj) return [];
    var ids = {};
    tracks().forEach(function (tr) { ids[tr.id] = true; });
    return data.clips.filter(function (c) { return c.p === proj.id && ids[c.t] && !C.isTake(c); });
  }
  // E1: with the clips of the take lanes (counts, sources in use, renames)
  function allClips() {
    if (!proj) return [];
    var ids = {};
    tracks().forEach(function (tr) { ids[tr.id] = true; });
    return data.clips.filter(function (c) { return c.p === proj.id && ids[c.t]; });
  }
  function sourceOf(sid) { return C.find(data, "sources", sid); }

  function nextM(id, old) {
    return Math.max(Date.now(), (data.tombs[id] || 0) + 1, old ? old.m + 1 : 0);
  }
  // Store a changed or new entity (stamped here: R27).
  function put(key, x) {
    var old = C.find(data, key, x.id);
    x.m = nextM(x.id, old);
    var part = C.emptyData(); part[key] = [x];
    data = C.mergeStudio(data, part);
    if (key === "projects" && proj && x.id === proj.id) proj = C.find(data, "projects", x.id);
  }
  function remove(key, id) {
    var x = C.find(data, key, id);
    if (!x) return;
    var part = C.emptyData();
    part.tombs[id] = Math.max(Date.now(), x.m);
    data = C.mergeStudio(data, part);
  }

  function snapshot() {
    if (!proj) return "";
    var pid = proj.id;
    return JSON.stringify({
      project: C.find(data, "projects", pid),
      tracks: C.ofProject(data, "tracks", pid),
      sources: C.ofProject(data, "sources", pid),
      clips: C.ofProject(data, "clips", pid)
    }, function (k, v) { return k === "m" ? undefined : v; });
  }
  // Bring the open project back to a snapshot: entities that are not in
  // it are deleted, the others are written with fresh stamps (R17).
  function restore(snap) {
    var s = JSON.parse(snap), pid = proj.id, part = C.emptyData(), now = Date.now();
    ["tracks", "sources", "clips"].forEach(function (key) {
      var keep = {};
      s[key].forEach(function (x) { keep[x.id] = true; });
      C.ofProject(data, key, pid).forEach(function (x) {
        if (!keep[x.id]) part.tombs[x.id] = Math.max(now, x.m);
      });
      s[key].forEach(function (x) {
        var n = Object.assign({}, x);
        n.m = nextM(x.id, C.find(data, key, x.id));
        part[key].push(n);
      });
    });
    if (s.project) {
      var p = Object.assign({}, s.project), nowP = C.find(data, "projects", p.id);
      if (nowP && nowP.rpp) p.rpp = nowP.rpp; else delete p.rpp;   // RT1: undo never moves the link to the REAPER file
      p.m = nextM(p.id, nowP);
      part.projects.push(p);
    }
    data = C.mergeStudio(data, part);
    proj = C.find(data, "projects", pid);
  }
  // Every change goes through edit(): undo point, store, redraw.
  function edit(fn, opts) {
    opts = opts || {};
    var before = snapshot();
    fn();
    var after = snapshot();
    if (after === before) { renderAll(); return; }
    if (before && (!opts.merge || !undoStack.length)) {
      undoStack.push(before);
      if (undoStack.length > MAX_UNDO) undoStack.shift();
    }
    redoStack = [];
    changed(opts);
  }
  function changed(opts) {
    dataVer++;
    saveSoon();
    keepSoon();                                      // D11: the undo history and the backups
    renderAll();
    if (!(opts && opts.live)) replayIfPlaying();
    else updateMix();
  }
  function undo() {
    if (!undoStack.length || recording) return;
    redoStack.push(snapshot());
    restore(undoStack.pop());
    fixSelection();
    changed();
    FX.render();
  }
  function redo() {
    if (!redoStack.length || recording) return;
    undoStack.push(snapshot());
    restore(redoStack.pop());
    fixSelection();
    changed();
    FX.render();
  }
  // Typing a name or dragging a slider is one undo step, not one per change.
  var lastField = "", lastAt = 0;
  function burst(field, extra) {
    var now = Date.now(), merge = field === lastField && now - lastAt < 1500;
    lastField = field; lastAt = now;
    return Object.assign({ merge: merge }, extra || {});
  }

  // ---------- STUDIO-DAW D11: project safety ----------
  // Undo and Redo survive a reload: this device keeps each song's history
  // (IndexedDB, never synced) with the state it ends in; it comes back
  // only while the song is still in that state (no edit from another
  // device in between). The 12 songs opened last keep theirs.
  var UH_DB = "oros-studio-undo", UH_KEEP = 50, UH_MAX = 16e6, UH_SONGS = 12, uhTimer = null, uhP = null;
  function uhDb() {
    if (uhP) return uhP;
    uhP = new Promise(function (ok, no) {
      if (!window.indexedDB) { no(new Error("noidb")); return; }
      var rq = indexedDB.open(UH_DB, 1);
      rq.onupgradeneeded = function () { rq.result.createObjectStore("h", { keyPath: "id" }); };
      rq.onsuccess = function () { ok(rq.result); };
      rq.onerror = function () { no(rq.error); };
    });
    uhP.catch(function () { uhP = null; });
    return uhP;
  }
  function uhTx(mode, fn) { return uhDb().then(function (db) { return new Promise(function (ok, no) { var tx = db.transaction("h", mode), st = tx.objectStore("h"), r = fn(st); tx.oncomplete = function () { ok(r && r.result); }; tx.onerror = function () { no(tx.error); }; }); }); }
  function uhTrim(list) {                            // the newest steps that fit
    var out = [], n = 0;
    for (var i = list.length - 1; i >= 0 && out.length < UH_KEEP; i--) { n += list[i].length; if (n > UH_MAX / 2) break; out.unshift(list[i]); }
    return out;
  }
  function uhSave() {
    if (!proj) return;
    var rec = { id: proj.id, at: snapshot(), u: uhTrim(undoStack), r: uhTrim(redoStack), t: Date.now() };
    uhTx("readwrite", function (st) {
      st.put(rec);
      var all = st.getAll();
      all.onsuccess = function () {
        all.result.sort(function (a, b) { return b.t - a.t; }).slice(UH_SONGS).forEach(function (x) { st.delete(x.id); });
      };
    }).then(null, function () {});
  }
  function uhLoad(pid) {
    uhTx("readonly", function (st) { return st.get(pid); }).then(function (rec) {
      if (!rec || !proj || proj.id !== pid || undoStack.length || redoStack.length || rec.at !== snapshot()) return;
      undoStack = rec.u || []; redoStack = rec.r || [];
      renderAll();
    }, function () {});
  }
  // Backups (REAPER's .rpp-bak, in orOS): at most one every 5 minutes while
  // the song changes, the newest 20 kept, in Studio/backups/<song>/ on the
  // orOS disk. Projects › Backups lists them; Restore is one Undo step.
  var BK_MS = 5 * 60 * 1000, bkLast = {}, bkTimer = null, bkSnap = {};
  function keepSoon() {
    clearTimeout(uhTimer); uhTimer = setTimeout(uhSave, 1500);
    if (!proj || !fsApi()) return;
    clearTimeout(bkTimer);
    bkTimer = setTimeout(function () { backupNow(false); }, 10000);
  }
  function backupNow(force) {
    var fs = fsApi(), p = proj;
    if (!fs || !p) return Promise.resolve(null);
    var snap = snapshot();
    if (!force && (Date.now() - (bkLast[p.id] || 0) < BK_MS || bkSnap[p.id] === snap)) return Promise.resolve(null);
    var dir = C.backupDir(p), name = C.backupName(new Date());
    bkLast[p.id] = Date.now(); bkSnap[p.id] = snap;
    return Promise.resolve(fs.writeBlob(dir + "/" + name, new Blob([C.backupBody(snap, new Date().toISOString())], { type: "application/json" }))).then(function () {
      return typeof fs.ls === "function" ? Promise.resolve(fs.ls(dir)) : [];
    }).then(function (list) {
      var names = (list || []).map(function (x) { return typeof x === "string" ? x : x && x.name; }).filter(Boolean);
      C.backupsToDrop(names).forEach(function (n) { try { Promise.resolve(fs.rm(dir + "/" + n)).catch(function () {}); } catch (e) {} });
      return name;
    }).then(null, function () { bkLast[p.id] = 0; bkSnap[p.id] = ""; return null; });
  }
  function openBackups() {
    var fs = fsApi();
    if (!proj || !fs) return;
    var ul = $("bk-list"), pid = proj.id, dir = C.backupDir(proj);
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    $("bk-empty").hidden = true;
    $("bk-status").textContent = "";
    showDlg("bk-dlg");
    Promise.resolve(typeof fs.ls === "function" ? fs.ls(dir) : []).then(null, function () { return []; }).then(function (list) {
      if (!proj || proj.id !== pid) return;
      var names = (list || []).map(function (x) { return typeof x === "string" ? x : x && x.name; }).filter(function (n) { return C.BACKUP_RE.test(n || ""); }).sort().reverse();
      $("bk-empty").hidden = !!names.length;
      names.forEach(function (n) {
        var li = el("li", "bk-item"), m = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})/.exec(n);
        var d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
        li.appendChild(el("span", "bk-when", d.toLocaleString(LANG, { dateStyle: "medium", timeStyle: "short" })));
        var b = el("button", "chip small", t("sb.restore"));
        b.type = "button";
        setLabel(b, t("sb.restore") + ": " + li.textContent);
        b.addEventListener("click", function () { restoreBackup(dir + "/" + n); });
        li.appendChild(b);
        ul.appendChild(li);
      });
    });
  }
  function restoreBackup(path) {
    var fs = fsApi(), pid = proj && proj.id;
    if (!fs || !pid) return;
    Promise.resolve(fs.readBlob(path)).then(function (b) { return b.text(); }).then(function (txt) {
      var snap = C.parseBackup(txt, pid);
      if (!snap || !proj || proj.id !== pid) { $("bk-status").textContent = t("sb.bad"); return; }
      stopAll();
      edit(function () { restore(snap); });
      fixSelection();
      FX.render();
      loadProjectAudio();
      hideDlg("bk-dlg");
      undoToast(t("sb.restored"), function () { undo(); });
    }, function () { $("bk-status").textContent = t("sb.bad"); });
  }

  // A project is made on the first real action (R16, R28).
  function ensureProject() {
    if (proj) return true;
    var p = C.normProject({ id: C.newId("p", Math.random), m: 0, name: t("proj.default", { n: data.projects.length + 1 }), bpm: C.DEFAULT.bpm, sig: C.DEFAULT.sig });
    put("projects", p);
    openProject(C.find(data, "projects", p.id));
    save();
    return true;
  }
  function openProject(p) {
    stopAll();
    flush();
    if (rtLock.pid && (!p || p.id !== rtLock.pid)) rppLockRelease();           // RT2
    proj = p || null;
    rf.on = false; if (abOut) abOut.gain.value = 1;                              // E7: each song starts with its own mix
    prefs.cur = proj ? proj.id : ""; savePrefs();
    undoStack = []; redoStack = [];
    selClip = ""; selTrack = "";
    playhead = 0;
    fixSelection();
    renderAll();
    if (proj) { loadProjectAudio(); uhLoad(proj.id); }
    if (proj && rppLink() && rtLock.pid !== proj.id) rppLockCheck();            // RT2
    contNote();
  }
  // CONT-1 W4: tell the shell which project is open (continue.js keeps the
  // reference and the name only, never the audio). On opening, and once at
  // the first tap or key after the start; nothing before that, so a
  // restored project never hides the one from the other device.
  var contLive = false;
  function contNote() {
    if (!contLive) return;
    try {
      var W = window.parent !== window ? window.parent.orosContinue : null;
      if (W && proj && proj.id) W.note("studio", { target: { project: proj.id }, title: String(proj.name || "") || "Studio" });
    } catch (e) {}
  }
  (function () {
    if (typeof document === "undefined") return;   // Node tests load parts of this file
    var once = function () {
      document.removeEventListener("pointerdown", once, true);
      document.removeEventListener("keydown", once, true);
      contLive = true;
      contNote();
    };
    document.addEventListener("pointerdown", once, true);
    document.addEventListener("keydown", once, true);
  })();
  function fixSelection() {
    var trs = tracks();
    if (selClip && !C.find(data, "clips", selClip)) selClip = "";
    if (selTrack && !trs.some(function (x) { return x.id === selTrack; })) selTrack = "";
    if (!selTrack && trs.length) selTrack = trs[0].id;
    if (prefs.arm && !trs.some(function (x) { return x.id === prefs.arm; })) { prefs.arm = ""; savePrefs(); }
  }

  // inst: an instrument (midi.js) for an instrument track; none = audio
  function addTrack(name, inst) {
    if (!ensureProject()) return null;
    var trs = tracks();
    if (trs.length >= C.MAX_TRACKS) { showToast(t("toast.maxTracks", { n: C.MAX_TRACKS })); return null; }
    var tr = C.normTrack({
      id: C.newId("t", Math.random), m: 0, p: proj.id,
      name: name || (inst ? t("snd." + inst) : t("track.default", { n: trs.length + 1 })),
      color: C.nextColor(trs),
      ord: trs.length ? trs[trs.length - 1].ord + 1 : 0,
      inst: inst || undefined
    });
    put("tracks", tr);
    selTrack = tr.id;
    return tr;
  }
  function deleteTrack(tid) {
    var tr = C.find(data, "tracks", tid);
    if (!tr) return;
    edit(function () {
      C.allClipsOfTrack(data, tid).forEach(function (c) { remove("clips", c.id); });
      remove("tracks", tid);
      fixSelection();
    });
    undoToast(t("toast.trackDeleted"), undo);
  }
  function moveTrack(tid, d) {
    var trs = tracks(), i = -1;
    trs.forEach(function (x, k) { if (x.id === tid) i = k; });
    var j = i + d;
    if (i < 0 || j < 0 || j >= trs.length) return;
    edit(function () {
      var a = Object.assign({}, trs[i]), b = Object.assign({}, trs[j]);
      var oa = a.ord; a.ord = b.ord; b.ord = oa;
      if (a.ord === b.ord) { a.ord = j; b.ord = i; }
      put("tracks", a); put("tracks", b);
    });
  }
  function setTrack(tid, fields, opts) {
    var tr = C.find(data, "tracks", tid);
    if (!tr) return;
    if (playing && prefs.amode[tid]) {               // D4: a move while playing is written
      if (typeof fields.vol === "number") capture(tid, "vol", fields.vol);
      if (typeof fields.pan === "number") capture(tid, "pan", fields.pan);
    }
    edit(function () { put("tracks", Object.assign({}, tr, fields)); }, opts);
  }
  // A new tempo moves the MIDI clips with it (same bars and beats);
  // audio clips stay where they are in time, unless they follow the tempo (D9 ft).
  function setProject(fields, opts) {
    if (!ensureProject()) return;
    edit(function () {
      var old = proj.bpm, oldKey = proj.key;
      put("projects", Object.assign({}, proj, fields));
      if (fields.bpm && proj.bpm !== old) retimeMidi(old / proj.bpm);
      if ("key" in fields && JSON.stringify(proj.key) !== JSON.stringify(oldKey)) followKey(oldKey, proj.key);
    }, opts);
  }
  // D7: tuning effects still on the old key follow the project's new one
  function followKey(oldKey, key) {
    var f = function (items) { return C.followKey(items, oldKey, key); }, mf = f(proj.fx);
    if (mf !== proj.fx) put("projects", Object.assign({}, proj, { fx: mf }));
    tracks().forEach(function (tr) { var n = f(tr.fx); if (n !== tr.fx) put("tracks", Object.assign({}, tr, { fx: n })); });
    allClips().forEach(function (c) { if (!c.fx) return; var n = f(c.fx); if (n !== c.fx) put("clips", Object.assign({}, c, { fx: n })); });
  }
  function retimeMidi(r) {
    allClips().forEach(function (c) {
      if (!C.followsTempo(c)) return;
      var n = C.retimeClip(c, r), src = C.isMidi(n) ? null : sourceOf(n.s);
      put("clips", src && n.lp !== 1 ? C.trimEnd(n, C.clipEnd(n), src.dur) : n);
    });
  }
  // an instrument track, or one that holds MIDI clips (an older Studio may have dropped its instrument)
  function isInst(tr) { return !!tr && (!!tr.inst || clipsOf(tr.id).some(C.isMidi)); }
  function instOf(tr) { return (tr && tr.inst) || "piano"; }
  function instName(tr) {
    var x = nxOf(tr), i = instOf(tr), sp = smpOf(tr);
    if (x) return "NULL " + FX.nameOf(x.id);
    if (sp) return SND.find(sp) ? packName(SND.find(sp)) : sp;
    return window.StudioMidi.PRESETS[i] ? t("snd." + i) : i;
  }
  // A sample instrument (sounds.js, from oros-sounds) plays the notes when
  // the track names one in smp and no NULL instrument comes first; until
  // it is downloaded, and in an older Studio, the built-in inst plays.
  var SND = window.StudioSounds, SFZ = window.StudioSfz;
  function packName(e) { return (e.names && e.names[LANG]) || e.name; }
  function packCat(k) { var x = t("smp.cat." + k); return x === "smp.cat." + k ? k : x; }
  function smpOf(tr) { return tr && tr.smp && !nxOf(tr) ? tr.smp : ""; }
  function projSmps() { return tracks().map(smpOf).filter(Boolean); }
  var smpTold = {};
  // download what the project's tracks play; then `after` (e.g. play again)
  // (`retry`: also the ones that failed before, e.g. on Play)
  function loadSmps(a, ids, after, retry) {
    var miss = ids.filter(function (id) { return !SND.get(id) && SND.state(id) !== "gone" && (retry || SND.state(id) !== "bad"); });
    if (!miss.length) return;
    var names = function (id) { var e = SND.find(id); return e ? packName(e) : id; };
    miss.forEach(function (id) { if (SND.state(id) !== "loading") live(t("smp.loading", { name: names(id) })); });
    SND.ensure(a, miss, function (id, n, total) { if (n === total || n % 8 === 0) live(t("smp.step", { name: names(id), n: n, total: total })); }).then(function () {
      miss.forEach(function (id) { if (SND.get(id)) showToast(t("smp.ready", { name: names(id) })); });
      if (after) after();
    }, function () {
      miss.forEach(function (id) { if (!SND.get(id) && !smpTold[id]) { smpTold[id] = 1; showToast(t("smp.fail", { name: names(id) })); } });
    });
  }
  // A NULL JSFX instrument (fx.js) plays the track's notes instead of a
  // built-in sound: it is the first item of the track's chain. The
  // track keeps a built-in sound of the same kind in inst, which an
  // older Studio (and the piano roll's drum names) go by.
  function nxOf(tr) { return tr && FX ? FX.instrumentOf(tr.fx) : null; }
  function soundOf(tr) { var x = nxOf(tr); return x ? "nx:" + x.id : smpOf(tr) ? "sm:" + tr.smp : instOf(tr); }
  function nxKind(id) {
    var e = (FX.instruments() || []).filter(function (x) { return x.id === id; })[0];
    return e && /\bdrum/.test(e.tags || "") ? "drums" : "piano";
  }
  // the sound choices of a <select>: the built-in ones, then the NULL instruments
  function fillSounds(sel) {
    sel.innerHTML = "";
    M.ORDER.forEach(function (id) { var o = el("option", "", t("snd." + id)); o.value = id; sel.appendChild(o); });
    var list = FX ? FX.instruments() : [];
    if (list.length) {
      var g = el("optgroup", "");
      g.label = "NULL JSFX";
      list.forEach(function (e) { var o = el("option", "", "NULL " + e.name); o.value = "nx:" + e.id; g.appendChild(o); });
      sel.appendChild(g);
    }
    var groups = {};
    SND.list().slice().sort(function (x, y) { return packName(x).localeCompare(packName(y), LANG); }).forEach(function (e) {
      var k = e.category || "Instruments";
      if (!groups[k]) { groups[k] = el("optgroup", ""); groups[k].label = t("smp.group", { cat: packCat(k) }); sel.appendChild(groups[k]); }
      var o = el("option", "", packName(e)); o.value = "sm:" + e.id; groups[k].appendChild(o);
    });
    var mine = SND.users();
    if (mine.length) {
      var gm = el("optgroup", "");
      gm.label = t("smp.mine");
      mine.forEach(function (e) { var o = el("option", "", e.name); o.value = "sm:" + e.id; gm.appendChild(o); });
      sel.appendChild(gm);
    }
  }
  // a <select>'s value for track `tr` (or the keys' own sound `snd`)
  function soundValue(sel, tr, snd) {
    var v = tr ? soundOf(tr) : snd;
    if (sel.querySelector('option[value="' + v + '"]')) return v;
    v = tr ? instOf(tr) : snd;
    return M.PRESETS[v] ? v : "piano";
  }
  function soundCount() { return M.ORDER.length + (FX ? FX.instruments().length : 0) + SND.list().length + SND.users().length; }
  // fields for a track that takes sound `v` (a built-in id or "nx:<id>"), or null (no room)
  function soundFields(tr, v) {
    var m = /^nx:([a-z0-9_]{1,40})$/.exec(v || "");
    if (m) {
      if (!FX.isInstrument(m[1])) return null;
      var fx = FX.withInstrument(tr.fx, m[1]);
      if (!fx) { showToast(t("fx.max", { n: C.MAX_FX })); return null; }
      return { fx: fx, inst: nxKind(m[1]), smp: undefined };
    }
    var sm = /^sm:([a-z0-9][a-z0-9-]{0,39})$/.exec(v || "");
    if (sm) {
      var e = SND.find(sm[1]);
      if (!e) return null;
      return { smp: e.id, inst: e.kind, fx: FX.withInstrument(tr.fx, null) };
    }
    if (!M.PRESETS[v]) return null;
    return { inst: v, smp: undefined, fx: FX.withInstrument(tr.fx, null) };
  }
  function setSound(tr, v) {
    var smk = /^sm:([a-z0-9][a-z0-9-]{0,39})$/.exec(v || "");
    if (rppLink() && smk) { keysSound(tr.id, smk[1]); return; }                      // P4: a sample instrument plays as a NULL Sample Keys set
    if (rppLink() && !/^nx:/.test(v || "")) { showToast(t("rt.off")); return; }   // RT1: only NULL JSFX instruments in a REAPER song
    var f = soundFields(tr, v);
    if (!f) return;
    setTrack(tr.id, f);
    if (f.smp) { var a = audio(); if (a) loadSmps(a, [f.smp], function () { replayIfPlaying(); syncKb(); }, true); }
  }

  // STUDIO-NULL-PARITY P4 (Chris 2026-12-21, option A): in a song linked to
  // REAPER a sample instrument (an oros-sounds pack or an imported one) is
  // made once into a NULL Sample Keys set (NULL JSFX's sfz2null.js: one
  // 44.1 kHz float WAV and a map, in /internal/Studio/keys/) and the track
  // plays it through NULL Sample Keys (Source: Set File), so REAPER, which
  // plays the same plugin and the same files, sounds the same
  var keysP = null, keysJobs = {};
  function keysLoad() {
    if (window.NULLSfz) return Promise.resolve(window.NULLSfz);
    if (keysP) return keysP;
    keysP = new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = "nullfx/runtime/sfz2null.js?v=" + VER;
      sc.onload = function () { if (window.NULLSfz) res(window.NULLSfz); else { keysP = null; rej(new Error("sfz2null")); } };
      sc.onerror = function () { keysP = null; rej(new Error("sfz2null")); };
      document.head.appendChild(sc);
    });
    return keysP;
  }
  // a pack's sample decoded at the set's rate (the browser resamples, so
  // sfz2null takes it as it is): { channels, srate, data interleaved }
  function keysDecode(ab, rate) {
    var Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!Off) return Promise.reject(new Error("nooffline"));
    return new Promise(function (res, rej) {
      var p = new Off(1, 1, rate).decodeAudioData(ab, res, rej);
      if (p && typeof p.then === "function") p.then(res, rej);
    }).then(function (buf) {
      var ch = buf.numberOfChannels, n = buf.length, data = new Float64Array(n * ch);
      for (var c = 0; c < ch; c++) { var src = buf.getChannelData(c); for (var j = 0; j < n; j++) data[j * ch + c] = src[j]; }
      return { channels: ch, srate: buf.sampleRate, data: data };
    });
  }
  // → the map's path, once the set is on the disk (made now, or kept from before)
  function keysMake(id) {
    if (keysJobs[id]) return keysJobs[id];
    var fs = fsApi(), mapPath = C.keysMapPath(id), rel = C.keysAudioRel(id);
    if (!fs) return Promise.reject(new Error("nodisk"));
    if (!mapPath) return Promise.reject(new Error("id"));
    var audioPath = C.keysAudioFor(mapPath, rel), RATE = 44100;
    var have = function (p) { return Promise.resolve().then(function () { return fs.readBlob(p); }).then(function (b) { return !!(b && b.size); }, function () { return false; }); };
    keysJobs[id] = Promise.all([have(mapPath), have(audioPath)]).then(function (h) {
      if (h[0] && h[1]) return mapPath;
      return Promise.all([keysLoad(), SND.raw(id)]).then(function (r) {
        var S = r[0], pk = r[1], parsed = S.parse(pk.text), names = S.samples(parsed.regions), bufs = {}, queue = names.slice(), fail = null;
        if (!names.length) throw new Error("empty");
        function next() {
          if (fail || !queue.length) return Promise.resolve();
          var n = queue.shift();
          return pk.read(n).then(function (ab) { return keysDecode(ab, RATE); })
            .then(function (b) { bufs[n] = b; }, function (e) { fail = e; }).then(next);
        }
        return Promise.all([next(), next(), next()]).then(function () {
          if (fail) throw fail;
          var set = S.build(parsed.regions, bufs, { rate: RATE, audio: rel });
          bufs = null;
          if (!set.zones) throw new Error("empty");
          var wavBytes = S.wav(set.audio, set.rate);
          // the audio first: a map on the disk means its set is whole
          return Promise.resolve(fs.writeBlob(audioPath, new Blob([wavBytes], { type: "audio/wav" })))
            .then(function () { return fs.writeBlob(mapPath, new Blob([set.text], { type: "text/plain" })); })
            .then(function () { return mapPath; });
        });
      });
    }).then(function (p) { delete keysJobs[id]; return p; }, function (e) { delete keysJobs[id]; throw e; });
    return keysJobs[id];
  }
  // the track plays sample instrument `id` through NULL Sample Keys
  function keysSound(tid, id) {
    var e = SND.find(id), name = e ? packName(e) : id;
    if (!fsApi()) { showToast(t("sk.noDisk")); return; }
    busy(t("sk.busy", { name: name }));
    Promise.all([keysMake(id), FX.loadCatalog()]).then(function (r) {
      busy(null);
      var mapPath = r[0], tr = C.find(data, "tracks", tid);
      if (!tr || !FX.isInstrument("sample_keys")) throw new Error("gone");
      var fx = FX.withInstrument(tr.fx, "sample_keys");
      if (!fx) { showToast(t("fx.max", { n: C.MAX_FX })); return; }
      fx = fx.map(function (x) {
        if (x.id !== "sample_keys") return x;
        return Object.assign({}, x, { s: Object.assign({}, x.s, { "12": 1, "13": 1 }), f: Object.assign({}, x.f, { "13": mapPath }) });
      });
      setTrack(tid, { fx: fx, inst: nxKind("sample_keys"), smp: undefined });
      showToast(t("sk.done", { name: name }));
    }).catch(function (err) {
      busy(null);
      showToast(err && err.message === "nodisk" ? t("sk.noDisk") : t("sk.fail", { name: name }));
    });
  }

  // ---------- 4. Audio files: disk, decoding, peaks ----------
  var buffers = {};      // source id → AudioBuffer
  var peakCache = {};    // source id → Float32Array
  var state = {};        // source id → "loading" | "ok" | "missing" | "bad"

  function fsApi() {
    try {
      var f = window.parent && window.parent !== window ? window.parent.orosFS : null;
      return f && typeof f.readBlob === "function" && typeof f.writeBlob === "function" ? f : null;
    } catch (e) { return null; }
  }
  function vaultApi() {
    try {
      var v = window.parent && window.parent !== window ? window.parent.orosVault : null;
      return v && typeof v.status === "function" ? v : null;
    } catch (e) { return null; }
  }
  function decode(arrayBuf) {
    var a = audio();
    if (!a) return Promise.reject(new Error("no audio"));
    return new Promise(function (res, rej) {
      var p = a.decodeAudioData(arrayBuf, res, rej);
      if (p && typeof p.then === "function") p.then(res, rej);
    });
  }
  function keepBuffer(sid, buf) {
    buffers[sid] = buf;
    var chans = [];
    for (var c = 0; c < Math.min(2, buf.numberOfChannels); c++) chans.push(buf.getChannelData(c));
    peakCache[sid] = C.peaks(chans, Math.max(1, Math.ceil(buf.duration * PEAKS_PER_S)));
    state[sid] = "ok";
  }
  var fetchToldAt = 0;              // DRV-MEDIA: one toast while sounds download
  function loadSource(src) {
    if (state[src.id] === "ok" || state[src.id] === "loading") return Promise.resolve();
    var fs = fsApi();
    if (!fs) { state[src.id] = "missing"; return Promise.resolve(); }
    state[src.id] = "loading";
    // DRV-MEDIA (Chris's PC test 2026-12-12): a sound of an orOS Drive
    // folder that is in the cloud only on this device (a REAPER song's
    // Media) is downloaded first, as opening it in Files does; it then
    // stays on the disk like any opened file
    var fetchCloud = function () {
      var V = vaultApi();
      if (!V || typeof V.isRemoteOnly !== "function" || typeof V.fetch !== "function") return Promise.resolve(null);
      return Promise.resolve(typeof V.odReady === "function" ? V.odReady() : null).catch(function () {}).then(function () {
        if (!V.isRemoteOnly(src.path)) return null;
        if (!fetchToldAt || Date.now() - fetchToldAt > 30000) { fetchToldAt = Date.now(); showToast(t("toast.fetching")); }
        return Promise.resolve(V.fetch(src.path)).then(function () { return fs.readBlob(src.path); });
      }).catch(function () { return null; });
    };
    return Promise.resolve(fs.readBlob(src.path)).catch(function () { return null; }).then(function (blob) {
      return blob || fetchCloud();
    }).then(function (blob) {
      if (!blob) throw { code: "ENOENT" };
      return blob.arrayBuffer();
    }).then(decode).then(function (buf) {
      keepBuffer(src.id, buf);
    }, function (e) {
      state[src.id] = e && typeof e.code === "string" ? "missing" : "bad";   // a disk error code, else undecodable
    });
  }
  var loadingAll = null, loadAgain = false;
  function loadProjectAudio() {
    if (!proj) return Promise.resolve();
    if (loadingAll) { loadAgain = true; return loadingAll; }
    var pid = proj.id;
    var list = C.ofProject(data, "sources", pid).filter(function (s) { return state[s.id] !== "ok"; });
    list.forEach(function (s) { delete state[s.id]; });
    if (!list.length) return Promise.resolve();
    renderLanes();
    loadingAll = list.reduce(function (p, s) {
      return p.then(function () { return loadSource(s); }).then(function () { if (proj && proj.id === pid) renderLanes(); });
    }, Promise.resolve()).then(function () {
      loadingAll = null;
      if (loadAgain) { loadAgain = false; return loadProjectAudio(); }
    });
    return loadingAll;
  }
  // Files that were missing may arrive with Vault Drive.
  var vaultUnsub = null;
  function watchVault() {
    var v = vaultApi();
    if (!v || typeof v.onStatus !== "function") return;
    try {
      vaultUnsub = v.onStatus(function (kind) {
        if (kind !== "done" || !proj) return;
        SND.scan().then(function () { renderTrackDlgIfOpen(); });
        var again = C.ofProject(data, "sources", proj.id).some(function (s) { return state[s.id] === "missing"; });
        if (again) {
          C.ofProject(data, "sources", proj.id).forEach(function (s) { if (state[s.id] === "missing") delete state[s.id]; });
          loadProjectAudio();
        }
      });
    } catch (e) {}
  }
  // Write a new audio file to the disk and make it a source.
  // lic: the sound's licence card, when it is known (free sounds)
  function addSource(name, ext, blob, buf, lic) {
    var fs = fsApi();
    if (!fs) return Promise.reject(new Error("nodisk"));
    var id = C.newId("s", Math.random), path = C.sourcePath(id, name, ext);
    return Promise.resolve(fs.writeBlob(path, blob)).then(function () {
      var src = C.normSource({ id: id, m: 0, p: proj.id, name: name, path: path, dur: buf.duration, ch: buf.numberOfChannels > 1 ? 2 : 1, lic: lic });
      put("sources", src);
      keepBuffer(id, buf);
      return C.find(data, "sources", id);
    });
  }
  // Files of a deleted project leave the disk once its Undo has passed.
  var pendingRm = {};
  function removeFilesLater(pid, paths) {
    clearTimeout(pendingRm[pid]);
    pendingRm[pid] = setTimeout(function () {
      delete pendingRm[pid];
      if (C.find(data, "projects", pid)) return;
      var fs = fsApi();
      if (!fs || typeof fs.rm !== "function") return;
      paths.forEach(function (p) { try { Promise.resolve(fs.rm(p)).catch(function () {}); } catch (e) {} });
    }, 9000);
  }

  // ---------- 5. Drawing ----------
  function zoom() { return prefs.zoom; }
  function headW() { var c = $("corner"); return c ? c.offsetWidth : 0; }
  function songLen() { return C.projectEnd(projClips()); }
  function timelineSec() {
    var view = $("view"), vis = (view.clientWidth - headW()) / zoom();
    var lp = proj && proj.loop ? proj.loop.b : 0;
    return Math.max(vis, songLen() + 30, lp + 10, playhead + 10, 30);
  }

  function renderHead() {
    $("title-view").textContent = proj ? (proj.name || t("proj.untitled")) : t("app.name");
    var n = tracks().length, tt = C.fmtTime(songLen()).replace(/\.\d+$/, "");
    $("title-sub").textContent = !n ? t("sub.none") : n === 1 ? t("sub.tracks1", { t: tt }) : t("sub.tracks", { n: n, t: tt });
    var bk = proj && proj.bk ? findBook(proj.bk) : null;
    if (bk) $("title-sub").textContent = t("bk.sub", { book: bk.name || t("bk.new"), part: $("title-sub").textContent });
    $("undo-btn").disabled = !undoStack.length || recording;
    $("redo-btn").disabled = !redoStack.length || recording;
  }
  function renderTransport() {
    var p = proj || C.normProject({ id: "pxxxxxxxx", m: 0 });
    var bi = $("bpm-in");
    if (document.activeElement !== bi) bi.value = String(p.bpm);
    $("sig-in").value = String(p.sig);
    $("snap-in").value = prefs.snap;
    var mi = $("master-in");
    if (document.activeElement !== mi) mi.value = String(p.vol);
    setLabel(mi, t("f.master") + ": " + dbTxt(p.vol));
    var mf = $("master-fx"), mn = FX.count(proj ? proj.fx : []);
    mf.classList.toggle("on", mn > 0);
    setLabel(mf, t("fx.openMaster") + (mn ? " (" + (mn === 1 ? t("fx.n1") : t("fx.n", { n: mn })) + ")" : ""));
    var lb = $("loop-btn"), lon = !!(proj && proj.loop.on);
    lb.setAttribute("aria-pressed", lon ? "true" : "false");
    lb.classList.toggle("on", lon);
    var kb = $("key-btn"), pk = proj && proj.key;
    kb.textContent = pk ? keyName(pk) : t("tu.keyBtn");
    kb.classList.toggle("on", !!pk);
    setLabel(kb, t("tu.keyTitle") + ": " + (pk ? keyName(pk) : t("tu.noKeyShort")));
    var mb = $("metro-btn");
    mb.setAttribute("aria-pressed", prefs.metro ? "true" : "false");
    mb.classList.toggle("on", prefs.metro);
    $("zoom-in").disabled = zoom() >= ZOOMS[ZOOMS.length - 1];
    $("zoom-out").disabled = zoom() <= ZOOMS[0];
    renderPlayState();
  }
  function renderPlayState() {
    var pb = $("play-btn"), rb = $("rec-btn");
    pb.innerHTML = playing && !recording ? ICON.pause : ICON.play;
    setLabel(pb, playing && !recording ? t("btn.pause") : t("btn.play"));
    pb.classList.toggle("on", !!playing && !recording);
    var fp = $("fx-play");
    fp.innerHTML = playing && !recording ? ICON.pause : ICON.play;
    setLabel(fp, playing && !recording ? t("btn.pause") : t("btn.play"));
    var pp = $("pr-play");
    pp.innerHTML = playing && !recording ? ICON.pause : ICON.play;
    setLabel(pp, playing && !recording ? t("btn.pause") : t("pr.play"));
    rb.classList.toggle("on", recording);
    setLabel(rb, recording ? t("btn.recStop") : t("btn.rec"));
    rb.setAttribute("aria-pressed", recording ? "true" : "false");
    document.body.classList.toggle("is-rec", recording);
    if (Remote) Remote.changed();
  }
  function dbTxt(db) { return db <= C.VOL_MIN ? t("db.off") : t("db", { n: (db > 0 ? "+" : "") + numTxt(db, 1) }); }
  function panTxt(p) { return p === 0 ? t("pan.c") : p < 0 ? t("pan.l", { n: -p }) : t("pan.r", { n: p }); }

  function renderRows() {
    var host = $("rows"), trs = tracks();
    host.innerHTML = "";
    var rt = C.routing(trs), aud = C.audibleIn(trs, rt);
    trs.forEach(function (tr) {
      var row = el("div", "row track" + (tr.id === selTrack ? " sel" : ""));
      row.setAttribute("data-t", tr.id);
      row.style.setProperty("--tc", tr.rgb || tr.color);
      // D0 folders: a folder track and the tracks inside it, indented
      if (rt.depth[tr.id]) row.style.setProperty("--depth", String(Math.min(rt.depth[tr.id], 4)));
      if (tr.bus === 1) row.classList.add("bus");
      var inst = isInst(tr);
      if (inst) row.classList.add("inst");
      var head = el("div", "head");
      var top = el("div", "h-top");
      var name = el("button", "h-name");
      name.type = "button";
      name.appendChild(el("span", "dot"));
      name.appendChild(el("span", "h-label", tr.name || t("track.default", { n: "" })));
      if (tr.fz) { var fzt = el("span", "fz-tag" + (fzBufs[tr.fz.path] && !fzBuf(tr) ? " stale" : ""), "❄"); fzt.setAttribute("aria-hidden", "true"); name.appendChild(fzt); row.classList.add("frozen"); }   // FRZ-1
      setLabel(name, (inst ? tr.name + " · " + t("mi.track", { inst: instName(tr) }) : tr.name) + (tr.bus === 1 ? " · " + t("track.folder") : "") + (tr.fz ? " · " + t(fzBufs[tr.fz.path] && !fzBuf(tr) ? "fz.stale" : "fz.badge") : ""));
      name.addEventListener("click", function () { selTrack = tr.id; renderRows(); });
      top.appendChild(name);
      var more = el("button", "icon-btn small h-more");
      more.type = "button"; more.innerHTML = ICON.dots;
      setLabel(more, t("track.more") + ": " + tr.name);
      more.addEventListener("click", function () { openTrack(tr.id); });
      top.appendChild(more);
      head.appendChild(top);
      var btns = el("div", "h-btns");
      btns.appendChild(toggleBtn("ms m", "M", tr.mute, t("track.mute"), function () { setTrack(tr.id, { mute: !tr.mute }, { live: true }); }));
      btns.appendChild(toggleBtn("ms s", "S", tr.solo, t("track.solo"), function () { setTrack(tr.id, { solo: !tr.solo }, { live: true }); }));
      btns.appendChild(toggleBtn("ms r", "R", prefs.arm === tr.id, t("track.arm"), function () { armTrack(tr.id); }));
      btns.appendChild(fxBtn("ms fx", tr.fx, t("fx.open") + ": " + tr.name, function () { FX.open(tr.id); }));
      var au = toggleBtn("ms au" + ((tr.auto || []).length ? " has" : ""), t("au.btn"), !!prefs.auto[tr.id], t("au.show") + ": " + tr.name, function () { toggleAuto(tr.id); });
      btns.appendChild(au);
      var nTk = C.laneNums(C.takesOfTrack(data, tr.id)).length;        // E1: the take lanes, when it has any
      if (nTk) btns.appendChild(toggleBtn("ms tk", String(nTk), !!prefs.takes[tr.id], t("tl.show", { n: nTk }) + ": " + tr.name, function () { toggleTakes(tr.id); }));
      head.appendChild(btns);
      var vol = el("input", "h-vol"), volAuto = !!C.activeLane(tr, "vol");
      vol.type = "range"; vol.min = String(C.VOL_MIN); vol.max = String(C.VOL_MAX); vol.step = "0.5"; vol.value = String(tr.vol);
      if (volAuto) vol.classList.add("auto");
      setLabel(vol, t("track.vol") + ": " + dbTxt(tr.vol) + (volAuto ? " (" + t("au.auto") + ")" : ""));
      vol.addEventListener("input", function () {
        var v = parseFloat(vol.value);
        setLabel(vol, t("track.vol") + ": " + dbTxt(v));
        setTrack(tr.id, { vol: v }, burst("vol" + tr.id, { live: true }));
      });
      head.appendChild(vol);
      if (!aud[tr.id]) row.classList.add("silent");
      row.appendChild(head);
      var lane = el("div", "lane");
      lane.setAttribute("data-t", tr.id);
      row.appendChild(lane);
      host.appendChild(row);
      if (prefs.takes[tr.id]) takeRows(tr).forEach(function (r) { host.appendChild(r); });
      if (prefs.auto[tr.id]) host.appendChild(autoRow(tr));
    });
    $("empty").hidden = trs.length > 0;
    $("add-track").disabled = trs.length >= C.MAX_TRACKS;
    renderLanes();
    syncKb();
  }
  // opens the Effects dialog; lit when the chain has effects that play
  function fxBtn(cls, items, label, fn) {
    var n = FX.count(items), b = el("button", cls + (n ? " on" : ""), t("fx.btn"));
    b.type = "button";
    b.setAttribute("aria-haspopup", "dialog");
    setLabel(b, label + (n ? " (" + (n === 1 ? t("fx.n1") : t("fx.n", { n: n })) + ")" : ""));
    b.addEventListener("click", fn);
    return b;
  }
  function toggleBtn(cls, txt, on, label, fn) {
    var b = el("button", cls + (on ? " on" : ""), txt);
    b.type = "button";
    b.setAttribute("aria-pressed", on ? "true" : "false");
    setLabel(b, label);
    b.addEventListener("click", fn);
    return b;
  }

  // D10: the song's tempo map (C.tempoMap), made again only when the song
  // or its tempo changes; snapP snaps to the grid under it.
  var tmCache = { p: null };
  function tmap() {
    var c = tmCache;
    if (c.p !== proj || c.tm !== (proj && proj.tm) || c.bpm !== (proj && proj.bpm) || c.sig !== (proj && proj.sig))
      tmCache = c = { p: proj, tm: proj && proj.tm, bpm: proj && proj.bpm, sig: proj && proj.sig, map: C.tempoMap(proj) };
    return c.map;
  }
  function snapP(sec, grid) { return C.snapAt(tmap(), sec, grid); }
  // D10: with tempo changes each stretch of the timeline gets its own bar
  // grid (one background layer per stretch, up to 64; past that the first).
  function setGrid(w) {
    var map = tmap(), z = zoom(), sh = $("sheet");
    if (map.length < 2 || map.length > 64) { sh.style.removeProperty("--grid"); return; }
    sh.style.setProperty("--grid", map.map(function (g, i) {
      var bw = C.barSec(g.bpm, g.sig) * z, x = g.t * z, end = i + 1 < map.length ? map[i + 1].t * z : w;
      var off = ((Math.ceil(g.b0 - 1e-6) - g.b0) * bw) % bw;
      return "repeating-linear-gradient(90deg, transparent 0 " + (bw - 1).toFixed(2) + "px, var(--border) " + (bw - 1).toFixed(2) + "px " + bw.toFixed(2) + "px) " +
        (x + off - bw + 1e-3).toFixed(2) + "px 0 / " + Math.max(1, end - x - off + bw).toFixed(2) + "px 100% no-repeat";
    }).join(", "));
  }
  function renderLanes() {
    var w = Math.ceil(timelineSec() * zoom());
    $("sheet").style.setProperty("--tl-w", w + "px");
    $("sheet").style.setProperty("--beat-w", (C.beatSec(proj ? proj.bpm : 120) * zoom()) + "px");
    $("sheet").style.setProperty("--bar-w", (C.barSec(proj ? proj.bpm : 120, proj ? proj.sig : 4) * zoom()) + "px");
    setGrid(w);
    [].forEach.call(document.querySelectorAll("#rows .lane"), function (lane) {
      var tid = lane.getAttribute("data-t"), list = clipsOf(tid);
      lane.innerHTML = "";
      list.forEach(function (c) { lane.appendChild(clipEl(c)); });
      if (!list.length && isInst(C.find(data, "tracks", tid))) lane.appendChild(el("span", "lane-hint", t("mi.dbl")));
    });
    [].forEach.call(document.querySelectorAll("#rows .a-lane"), drawAuto);
    [].forEach.call(document.querySelectorAll("#rows .tk-lane"), drawTakeLane);
    renderRuler();
    renderPlayhead();
    renderClipbar();
    renderHead();
  }
  function clipEl(c) {
    if (C.isMidi(c)) return midiClipEl(c);
    var src = sourceOf(c.s), st = state[c.s] || "loading";
    var d = el("div", "clip" + (isSel(c.id) ? " sel" : "") + (c.grp ? " grp" : "") + (st !== "ok" ? " " + st : "") + clipFlags(c));
    d.setAttribute("data-c", c.id);
    d.style.left = (c.at * zoom()) + "px";
    d.style.width = Math.max(4, c.len * zoom()) + "px";
    d.tabIndex = 0;
    d.setAttribute("role", "button");
    var name = src ? src.name : "";
    d.setAttribute("aria-label", name + ", " + C.fmtTime(c.at) + " – " + C.fmtTime(C.clipEnd(c)) + flagsTxt(c));
    d.appendChild(el("span", "c-name", name));
    if (st === "ok") {
      var cv = el("canvas", "c-wave");
      d.appendChild(cv);
      drawWave(cv, c);
    } else {
      d.appendChild(el("span", "c-state", st === "missing" ? t("clip.missing") : st === "bad" ? t("clip.bad") : t("clip.loading")));
    }
    if (c.fi > 0) { var fi = el("span", "c-fade in"); fi.style.width = (c.fi * zoom()) + "px"; d.appendChild(fi); }
    if (c.fo > 0) { var fo = el("span", "c-fade out"); fo.style.width = (c.fo * zoom()) + "px"; d.appendChild(fo); }
    // D6: fade handles on the top corners (drag; right-click: the shape)
    var hi = el("span", "c-fh in"), ho = el("span", "c-fh out");
    hi.style.left = (c.fi * zoom()) + "px"; ho.style.right = (c.fo * zoom()) + "px";
    hi.title = t("f.fadeIn") + " · " + t("fade." + (c.fis || "lin")); ho.title = t("f.fadeOut") + " · " + t("fade." + (c.fos || "lin"));
    d.appendChild(hi); d.appendChild(ho);
    (c.sm || []).forEach(function (m, i) {                     // R4: stretch markers (drag; double-click removes)
      var x = (m[1] - c.off) / C.clipRate(c);
      if (x < 0 || x > c.len) return;
      var h = el("span", "c-sm");
      h.style.left = (x * zoom()) + "px";
      h.setAttribute("data-i", String(i));
      h.title = t("sm.handle");
      d.appendChild(h);
    });
    if (prefs.tenv && !C.isMidi(c)) envOverlay(d, c);        // R5: the take envelope shown
    d.appendChild(el("span", "c-edge l"));
    d.appendChild(el("span", "c-edge r"));
    return d;
  }
  // R5: a take envelope over an audio clip: its line and its points
  // (Shift+click adds a point, drag moves it, double-click removes it)
  function envKey() { return prefs.tenv === "p" ? "ep" : "ev"; }
  function envOverlay(d, c) {
    var k = prefs.tenv, env = c[envKey()] || [], w = Math.max(1, c.len * zoom()), r = C.clipRate(c), NS = "http://www.w3.org/2000/svg";
    var xOf = function (q) { return (q - c.off) / r * zoom(); }, pts = [];
    if (!env.length) pts.push([0, C.envY(k, 0)], [w, C.envY(k, 0)]);
    else {
      pts.push([0, C.envY(k, C.envAt(env, C.clipQ(c, 0)))]);
      env.forEach(function (m) { var x = xOf(m[0]); if (x > 0 && x < w) pts.push([x, C.envY(k, m[1])]); });
      pts.push([w, C.envY(k, C.envAt(env, C.clipQ(c, c.len)))]);
    }
    var svg = document.createElementNS(NS, "svg"), pl = document.createElementNS(NS, "polyline");
    svg.setAttribute("class", "c-env " + k); svg.setAttribute("viewBox", "0 0 " + w + " 100"); svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-hidden", "true");
    pl.setAttribute("points", pts.map(function (q) { return q[0].toFixed(1) + "," + (q[1] * 100).toFixed(1); }).join(" "));
    svg.appendChild(pl); d.appendChild(svg);
    env.forEach(function (m, i) {
      var x = xOf(m[0]);
      if (x < 0 || x > w) return;
      var h = el("span", "c-ev " + k);
      h.style.left = x + "px"; h.style.top = (C.envY(k, m[1]) * 100) + "%";
      h.setAttribute("data-i", String(i));
      h.title = envTxt(k, m[1]) + " · " + t("en.handle");
      d.appendChild(h);
    });
  }
  function envTxt(k, v) { return k === "p" ? (v > 0 ? "+" : "") + v.toFixed(2) + " st" : (v <= C.ENV_V[0] ? "-inf" : (v > 0 ? "+" : "") + v.toFixed(1)) + " dB"; }
  // R1: muted and locked clips
  function clipFlags(c) { return (c.mu === 1 ? " mu" : "") + (c.lk === 1 ? " lk" : ""); }
  function flagsTxt(c) { return (c.mu === 1 ? ", " + t("ac.isMuted") : "") + (c.lk === 1 ? ", " + t("ac.isLockedS") : ""); }
  function clipName(c) {
    if (!C.isMidi(c)) { var src = sourceOf(c.s); return src ? src.name : ""; }
    var tr = C.find(data, "tracks", c.t);
    return c.name || (tr ? tr.name : "") || t("mi.clip");
  }
  // a MIDI clip: its notes as small bars
  function midiClipEl(c) {
    var d = el("div", "clip midi" + (isSel(c.id) ? " sel" : "") + (c.grp ? " grp" : "") + clipFlags(c));
    d.setAttribute("data-c", c.id);
    d.style.left = (c.at * zoom()) + "px";
    d.style.width = Math.max(4, c.len * zoom()) + "px";
    d.tabIndex = 0;
    d.setAttribute("role", "button");
    var name = clipName(c);
    d.setAttribute("aria-label", t("mi.clip") + ": " + name + ", " + C.fmtTime(c.at) + " – " + C.fmtTime(C.clipEnd(c)) + ", " + t("mi.notesN", { n: c.n.length }) + flagsTxt(c));
    d.appendChild(el("span", "c-name", name));
    var cv = el("canvas", "c-wave");
    d.appendChild(cv);
    drawNotes(cv, c);
    d.appendChild(el("span", "c-edge l"));
    d.appendChild(el("span", "c-edge r"));
    return d;
  }
  function drawNotes(cv, c) {
    var w = Math.max(1, Math.min(4096, Math.round(c.len * zoom()))), h = 48;
    cv.width = w; cv.height = h;
    var g = cv.getContext("2d");
    if (!g) return;
    var vis = c.n.filter(function (q) { return q[1] >= c.off && q[1] < c.off + c.len; });
    if (!vis.length) return;
    var lo = 127, hi = 0;
    vis.forEach(function (q) { lo = Math.min(lo, q[0]); hi = Math.max(hi, q[0]); });
    if (hi - lo < 12) { var mid = (hi + lo) / 2; lo = Math.floor(mid - 6); hi = Math.ceil(mid + 6); }
    var rows = hi - lo + 1, rh = Math.max(1, Math.min(4, (h - 4) / rows)), k = w / c.len;
    g.fillStyle = "rgba(255,255,255,0.9)";
    vis.forEach(function (q) {
      var x = (q[1] - c.off) * k, y = 2 + (hi - q[0]) * (h - 4 - rh) / Math.max(1, rows - 1);
      g.globalAlpha = 0.45 + 0.55 * q[3] / 127;
      g.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(Math.min(q[2], c.off + c.len - q[1]) * k) - 1), Math.max(1, Math.round(rh)));
    });
    g.globalAlpha = 1;
  }
  function drawWave(cv, c) {
    var pk = peakCache[c.s];
    if (!pk) return;
    var w = Math.max(1, Math.min(4096, Math.round(c.len * zoom()))), h = 48;
    cv.width = w; cv.height = h;
    var g = cv.getContext("2d");
    if (!g) return;
    var n = pk.length / 2, cg = C.dbToGain(c.gain), dur = n / PEAKS_PER_S, rate = C.clipRate(c);
    g.fillStyle = "rgba(255,255,255,0.85)";
    for (var x = 0; x < w; x++) {
      // D0: playrate, loop and reverse (the reversed file's time back to the file's)
      var t0 = C.srcPos(c, (x / w) * c.len, C.warpDur(c, dur)), t1 = t0 + (c.len / w) * rate;
      if (c.sm) { t0 = C.warpMap(c.sm, t0); t1 = C.warpMap(c.sm, t1); }          // R4: the file's time under the markers
      if (c.rv === 1) { var r0 = dur - t1; t1 = dur - t0; t0 = r0; }
      var b0 = Math.floor(Math.max(0, t0) * PEAKS_PER_S), b1 = Math.max(b0 + 1, Math.floor(t1 * PEAKS_PER_S));
      var lo = 0, hi = 0;
      for (var b = b0; b < b1 && b < n; b++) { if (pk[b * 2] < lo) lo = pk[b * 2]; if (pk[b * 2 + 1] > hi) hi = pk[b * 2 + 1]; }
      var fg = C.fadeGainAt(c, (x + 0.5) / w * c.len) * cg;
      lo = clamp(lo * fg, -1, 1); hi = clamp(hi * fg, -1, 1);
      var y0 = Math.round(h / 2 - hi * h / 2), y1 = Math.round(h / 2 - lo * h / 2);
      g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
    }
  }

  function renderRuler() {
    var r = $("ruler"), z = zoom();
    r.innerHTML = "";
    var map = tmap(), bar = Infinity, every = 1;
    map.forEach(function (g) { bar = Math.min(bar, C.barSec(g.bpm, g.sig)); });
    while (bar * every * z < 48) every *= 2;
    var total = timelineSec();
    C.barLines(map, 0, total, every).forEach(function (q) {
      var m = el("span", "tick", String(q.n));
      m.style.left = (q.t * z) + "px";
      r.appendChild(m);
    });
    if (map.length > 1) map.slice(1).forEach(function (g) {      // D10: where the tempo changes
      var f = el("span", "tmk", g.bpm + (g.sig !== map[0].sig ? " " + g.sig + "/4" : ""));
      f.style.left = (g.t * z) + "px";
      f.title = t("tc.at", { t: C.fmtTime(g.t), bpm: g.bpm, sig: g.sig });
      r.appendChild(f);
    });
    (proj && proj.rg ? proj.rg : []).forEach(function (q, i) {      // D10: regions
      var g = el("span", "rgn" + (rdrag && rdrag.sec === i ? " drag" : ""), regionName(q, i));
      g.style.left = (q.a * z) + "px";
      g.style.width = Math.max(2, (q.b - q.a) * z) + "px";
      g.title = regionName(q, i) + ": " + C.fmtTime(q.a) + " – " + C.fmtTime(q.b) + " · " + t("ar.dragHint");
      g.setAttribute("data-i", String(i));
      r.appendChild(g);
      if (rdrag && rdrag.sec === i && rdrag.to != null) {       // E4: where the dragged section goes
        var gh = el("span", "rgn-to");
        gh.style.left = (rdrag.to * z) + "px";
        r.appendChild(gh);
      }
    });
    // markers (chapters of a podcast episode), wave P1
    var PD = window.StudioPodcast;
    (proj && PD ? PD.normMarkers(proj.mk) : []).forEach(function (x) {
      var f = el("span", "mk", x.n);
      f.style.left = (x.t * z) + "px";
      f.title = C.fmtTime(x.t) + (x.n ? " · " + x.n : "");
      r.appendChild(f);
    });
    if (proj && (proj.loop.b > proj.loop.a)) {
      var lp = el("div", "loop" + (proj.loop.on ? " on" : ""));
      lp.style.left = (proj.loop.a * z) + "px";
      lp.style.width = ((proj.loop.b - proj.loop.a) * z) + "px";
      r.appendChild(lp);
    }
    r.setAttribute("aria-valuemax", String(Math.round(total)));
  }
  function renderPlayhead() {
    var pos = playing ? position() : playhead;
    $("playhead").style.transform = "translateX(" + (headW() + pos * zoom()) + "px)";
    var r = $("ruler");
    r.setAttribute("aria-valuenow", String(Math.round(pos * 10) / 10));
    r.setAttribute("aria-valuetext", C.fmtTime(pos));
    $("clock-time").textContent = C.fmtTime(pos);
    var bb = C.barBeatAt(tmap(), pos);
    $("clock-bar").textContent = bb.bar + "." + bb.beat;
    if (!playing && Remote) Remote.changed();
  }
  // Keep the playhead in view while playing.
  function followPlayhead(pos) {
    var view = $("view"), x = headW() + pos * zoom(), left = view.scrollLeft + headW();
    if (x > view.scrollLeft + view.clientWidth - 40 || x < left) view.scrollLeft = Math.max(0, x - headW() - 40);
  }

  function renderClipbar() {
    var c = selClip ? C.find(data, "clips", selClip) : null, bar = $("clipbar");
    bar.hidden = !c;
    document.body.classList.toggle("has-clip", !!c);
    if (!c) return;
    var midi = C.isMidi(c), nSel = selIds().length;
    $("clip-name").textContent = nSel > 1 ? t("ed.selN", { n: nSel }) : clipName(c);
    $("glue-btn").hidden = nSel < 2;
    $("rev-btn").hidden = midi; $("norm-btn").hidden = midi;
    var all = selClips().filter(Boolean);
    $("cmu-btn").setAttribute("aria-pressed", all.length && all.every(function (x) { return x.mu === 1; }) ? "true" : "false");
    $("clk-btn").setAttribute("aria-pressed", all.length && all.every(function (x) { return x.lk === 1; }) ? "true" : "false");
    $("env-btn").textContent = t(prefs.tenv === "v" ? "en.btnV" : prefs.tenv === "p" ? "en.btnP" : "en.btn");   // R5
    $("env-btn").setAttribute("aria-pressed", prefs.tenv ? "true" : "false");
    if ($("item-dlg").open) renderItem();
    $("notes-btn").hidden = !midi;
    $("lic-btn").hidden = midi;
    $("stems-btn").hidden = midi || !fsApi();
    $("vc-btn").hidden = midi || !fsApi();
    $("tm-btn").hidden = midi;
    $("tune-btn").hidden = midi || !fsApi();
    $("smk-btn").hidden = midi || !fsApi();
    $("tx-btn").hidden = midi;
    $("spx-btn").hidden = midi;                     // R8
    $("fi-field").hidden = midi;
    $("fo-field").hidden = midi;
    var gi = $("gain-in"), fi = $("fi-in"), fo = $("fo-in");
    var maxF = Math.max(0.01, Math.min(10, c.len));
    fi.max = String(maxF); fo.max = String(maxF);
    fi.step = fo.step = maxF > 2 ? "0.05" : "0.01";
    if (document.activeElement !== gi) gi.value = String(c.gain);
    if (document.activeElement !== fi) fi.value = String(c.fi);
    if (document.activeElement !== fo) fo.value = String(c.fo);
    $("gain-out").textContent = dbTxt(c.gain);
    $("fi-out").textContent = t("sec", { n: numTxt(c.fi, 2) });
    $("fo-out").textContent = t("sec", { n: numTxt(c.fo, 2) });
  }
  function renderAll() {
    rppUi();
    renderTransport();
    renderAb();
    renderRows();
    if (Mixer) Mixer.changed();
    if (Roll && Roll.isOpen()) Roll.render();
    if (Remote) Remote.changed();
    if (Pocket) Pocket.changed();                     // POCKET-1
  }

  // ---------- 5b. Automation lanes ----------
  // Under a track (its "A" button, or Automation in its settings on a
  // phone): one lane at a time, picked in the list (volume, pan or an
  // effect slider); lanes with points play whichever is shown. Tap an
  // empty spot to add a point, drag a point to move it, double-click it
  // or press Delete to remove it. The line between points is what plays.
  var SVGNS = "http://www.w3.org/2000/svg";
  var AMODES = ["read", "touch", "latch", "write"];
  var A_PAD = 6;                   // px above the top and below the bottom value
  var aSel = null;                 // { tid, k, i }: the selected point
  var adrag = null;
  function toggleAuto(tid) {
    if (prefs.auto[tid]) delete prefs.auto[tid]; else prefs.auto[tid] = true;
    savePrefs();
    renderRows();
  }
  // What a lane can follow on this track: [{ k, name, min, max, sl? }]
  function laneOptions(tr) {
    var out = [{ k: "vol", name: t("au.vol"), min: C.VOL_MIN, max: C.VOL_MAX }, { k: "pan", name: t("au.pan"), min: -100, max: 100 }];
    FX.params(tr.fx, renderLanesFast).forEach(function (p) { out.push({ k: p.k, name: p.name, min: p.sl.min, max: p.sl.max, sl: p.sl }); });
    return out;
  }
  function laneOpt(tr, k) {
    var list = laneOptions(tr);
    return list.filter(function (o) { return o.k === k; })[0] || list[0];
  }
  function laneOf(tr, k) { return (tr.auto || []).filter(function (x) { return x.k === k; })[0] || null; }
  function laneKey(tr) { return laneOpt(tr, prefs.autoSel[tr.id] || "vol").k; }
  function laneText(o, v) {
    if (o.k === "vol") return dbTxt(v);
    if (o.k === "pan") return panTxt(Math.round(v));
    return FX.valueText(o.sl, v);
  }
  function lanePos(o, v) { return o.max === o.min ? 0 : clamp((v - o.min) / (o.max - o.min), 0, 1); }
  function laneVal(o, pos) {
    var v = o.min + clamp(pos, 0, 1) * (o.max - o.min);
    if (o.k === "vol") return Math.round(v * 10) / 10;
    if (o.k === "pan") return Math.round(v);
    return C.sliderStep(o.sl, v);
  }
  // the value the parameter has without automation
  function staticVal(tr, o) {
    if (o.k === "vol") return tr.vol;
    if (o.k === "pan") return tr.pan;
    var f = C.laneFx(o.k), x = (tr.fx || []).filter(function (y) { return y.u === f.u; })[0];
    return C.fxValue(x, o.sl);
  }
  function autoRow(tr) {
    var k = laneKey(tr), o = laneOpt(tr, k), lane = laneOf(tr, k);
    var row = el("div", "row auto"), head = el("div", "head a-head");
    row.setAttribute("data-t", tr.id);
    row.style.setProperty("--tc", tr.color);
    var sel = el("select", "a-sel");
    setLabel(sel, t("au.param") + ": " + tr.name);
    laneOptions(tr).forEach(function (x) {
      var has = !!laneOf(tr, x.k), op = el("option", "", has ? "● " + x.name : x.name);
      op.value = x.k;
      if (has) op.setAttribute("aria-label", t("au.used", { name: x.name }));
      sel.appendChild(op);
    });
    sel.value = k;
    sel.addEventListener("change", function () { prefs.autoSel[tr.id] = sel.value; savePrefs(); aSel = null; renderRows(); });
    head.appendChild(sel);
    // D4: how moves during playback are written
    var md = el("select", "a-mode");
    setLabel(md, t("au.mode") + ": " + tr.name);
    AMODES.forEach(function (m) { var op = el("option", "", t("au.m." + m)); op.value = m; md.appendChild(op); });
    md.value = prefs.amode[tr.id] || "read";
    md.addEventListener("change", function () {
      if (md.value === "read") delete prefs.amode[tr.id]; else prefs.amode[tr.id] = md.value;
      savePrefs(); renderRows();
    });
    if (prefs.amode[tr.id]) md.classList.add("on");
    head.appendChild(md);
    var btns = el("div", "a-btns");
    var on = el("button", "ms a-on" + (lane && lane.on !== false ? " on" : ""));
    on.type = "button"; on.innerHTML = ICON.power;
    on.setAttribute("aria-pressed", lane && lane.on !== false ? "true" : "false");
    on.disabled = !lane;
    setLabel(on, t("au.on") + ": " + o.name);
    on.addEventListener("click", function () { setLaneOf(tr.id, k, { on: lane.on === false }); });
    btns.appendChild(on);
    var del = el("button", "ms a-del");
    del.type = "button"; del.innerHTML = ICON.close;
    del.disabled = !(lane && aSel && aSel.tid === tr.id && aSel.k === k && lane.p[aSel.i]);
    setLabel(del, t("au.delPt"));
    del.addEventListener("click", function () { if (aSel) delPoint(aSel.tid, aSel.k, aSel.i); });
    btns.appendChild(del);
    var clr = el("button", "ms a-clr");
    clr.type = "button"; clr.innerHTML = ICON.trash;
    clr.disabled = !lane;
    setLabel(clr, t("au.clear") + ": " + o.name);
    clr.addEventListener("click", function () {
      aSel = null;
      setLaneOf(tr.id, k, { p: [] });
      undoToast(t("au.cleared"), undo);
    });
    btns.appendChild(clr);
    var thin = el("button", "ms a-thin", "∿");
    thin.type = "button";
    thin.disabled = !(lane && lane.p.length > 2);
    setLabel(thin, t("au.thin") + ": " + o.name);
    thin.addEventListener("click", function () {
      var n = C.thinPoints(lane.p, 0.01, k);
      aSel = null; aMulti = null;
      setLaneOf(tr.id, k, { p: n });
      live(t("au.thinned", { a: lane.p.length, b: n.length }));
    });
    btns.appendChild(thin);
    head.appendChild(btns);
    row.appendChild(head);
    var area = el("div", "a-lane" + (lane && lane.on === false ? " off" : ""));
    area.setAttribute("data-t", tr.id);
    area.setAttribute("data-k", k);
    area.setAttribute("role", "group");
    setLabel(area, t("au.lane", { name: o.name }));
    row.appendChild(area);
    return row;
  }
  function svgEl(tag, cls) { var n = document.createElementNS(SVGNS, tag); if (cls) n.setAttribute("class", cls); return n; }
  // the line, its points and the hint, for one lane element
  function drawAuto(area) {
    var tr = C.find(data, "tracks", area.getAttribute("data-t"));
    if (!tr) return;
    var k = area.getAttribute("data-k"), o = laneOpt(tr, k), lane = laneOf(tr, k), z = zoom();
    var w = Math.ceil(timelineSec() * z), h = area.clientHeight || 60;
    var y = function (v) { return Math.round((A_PAD + (1 - lanePos(o, v)) * (h - 2 * A_PAD)) * 10) / 10; };
    area.innerHTML = "";
    var svg = svgEl("svg", "a-svg");
    svg.setAttribute("width", String(w)); svg.setAttribute("height", String(h));
    svg.setAttribute("aria-hidden", "true");
    var pts = lane ? lane.p : [], d;
    if (!pts.length) d = "M0," + y(staticVal(tr, o)) + "H" + w;
    else {
      d = "M0," + y(pts[0][1]);
      pts.forEach(function (q, i) {
        var pr = pts[i - 1], sh = pr ? pr[2] || 0 : 0, X = function (tt) { return Math.round(tt * z * 10) / 10; };
        if (sh === 1) d += "H" + X(q[0]);                                   // square: holds, then jumps
        else if ((sh === 2 || sh === 3) && q[0] > pr[0]) {
          for (var j = 1; j < 12; j++) d += "L" + X(pr[0] + (q[0] - pr[0]) * j / 12) + "," + y(pr[1] + (q[1] - pr[1]) * C.shapeAt(sh, j / 12));
        }
        d += "L" + X(q[0]) + "," + y(q[1]);
      });
      d += "H" + w;
      var fill = svgEl("path", "a-fill");
      fill.setAttribute("d", d + "V" + h + "H0Z");
      svg.appendChild(fill);
    }
    var line = svgEl("path", "a-line" + (pts.length ? "" : " static"));
    line.setAttribute("d", d);
    svg.appendChild(line);
    area.appendChild(svg);
    pts.forEach(function (q, i) {
      var b = el("span", "a-pt" + (aSel && aSel.tid === tr.id && aSel.k === k && aSel.i === i ? " sel" : "") +
        (multiHas(tr.id, k, i) ? " multi" : "") + (q[2] ? " sh" + q[2] : ""));
      b.style.left = (q[0] * z) + "px";
      b.style.top = y(q[1]) + "px";
      b.tabIndex = 0;
      b.setAttribute("role", "slider");
      b.setAttribute("data-i", String(i));
      b.setAttribute("aria-valuemin", String(Math.min(o.min, o.max)));
      b.setAttribute("aria-valuemax", String(Math.max(o.min, o.max)));
      b.setAttribute("aria-valuenow", String(q[1]));
      b.setAttribute("aria-valuetext", laneText(o, q[1]));
      setLabel(b, t("au.pt", { t: C.fmtTime(q[0]), v: laneText(o, q[1]) }));
      area.appendChild(b);
    });
    if (aSel && aSel.tid === tr.id && aSel.k === k && pts[aSel.i]) {
      var tip = el("span", "a-tip", laneText(o, pts[aSel.i][1]));
      tip.style.left = (pts[aSel.i][0] * z) + "px";
      tip.style.top = Math.max(0, y(pts[aSel.i][1]) - 26) + "px";
      tip.setAttribute("aria-hidden", "true");
      area.appendChild(tip);
    }
    if (!pts.length) area.appendChild(el("span", "a-hint", t("au.hint")));
  }
  function setLaneOf(tid, k, fields, opts) {
    var tr = C.find(data, "tracks", tid);
    if (!tr) return;
    if (!laneOf(tr, k) && (tr.auto || []).length >= C.MAX_LANES) { showToast(t("au.max", { n: C.MAX_LANES })); return; }
    edit(function () { put("tracks", Object.assign({}, tr, { auto: C.setLane(tr, k, fields) })); }, opts);
  }
  function delPoint(tid, k, i) {
    var tr = C.find(data, "tracks", tid), lane = tr && laneOf(tr, k);
    if (!lane || !lane.p[i]) return;
    var p = lane.p.slice(); p.splice(i, 1);
    aSel = p.length ? { tid: tid, k: k, i: Math.max(0, i - 1) } : null;
    setLaneOf(tid, k, { p: p });
    focusPoint();
  }
  function focusPoint() {
    if (!aSel) return;
    var n = document.querySelector('#rows .a-lane[data-t="' + aSel.tid + '"] .a-pt[data-i="' + aSel.i + '"]');
    if (n) n.focus();
  }
  // a pointer position in a lane -> [time, value]
  function lanePoint(area, o, clientX, clientY) {
    var r = area.getBoundingClientRect(), h = area.clientHeight || 60;
    var sec = Math.max(0, (clientX - r.left) / zoom());
    sec = snapP(sec, prefs.snap);
    var pos = 1 - (clientY - r.top - A_PAD) / Math.max(1, h - 2 * A_PAD);
    return [Math.min(C.MAX_SEC, Math.round(sec * 1e4) / 1e4), laneVal(o, pos)];
  }
  function autoDown(e, area) {
    var tid = area.getAttribute("data-t"), k = area.getAttribute("data-k"), tr = C.find(data, "tracks", tid);
    if (!tr || !proj) return;
    var pt = e.target.closest && e.target.closest(".a-pt");
    if (pt) {
      e.preventDefault();
      var pi = +pt.getAttribute("data-i");
      // D4: Shift+click adds a point to the selection; dragging one of them moves them all
      if (e.shiftKey) {
        if (!aMulti || aMulti.tid !== tid || aMulti.k !== k) aMulti = { tid: tid, k: k, set: {} };
        if (aSel && aSel.tid === tid && aSel.k === k) aMulti.set[aSel.i] = 1;
        if (aMulti.set[pi]) delete aMulti.set[pi]; else aMulti.set[pi] = 1;
      } else if (!multiHas(tid, k, pi)) aMulti = null;
      aSel = { tid: tid, k: k, i: pi };
      var lane0 = laneOf(tr, k);
      adrag = { mode: "pt", tid: tid, k: k, i: aSel.i, x0: e.clientX, y0: e.clientY, moved: false, pid: e.pointerId, before: snapshot(), area: area,
                orig: lane0 ? lane0.p.map(function (q) { return q.slice(); }) : [] };
      try { $("rows").setPointerCapture(e.pointerId); } catch (err) {}
      renderRows();
      focusPoint();
      return;
    }
    // D4: Alt+drag draws, Shift+drag selects the points under it
    if (e.altKey || e.shiftKey) {
      e.preventDefault();
      adrag = { mode: e.altKey ? "draw" : "band", tid: tid, k: k, x0: e.clientX, y0: e.clientY, moved: false, pid: e.pointerId, area: area,
                before: snapshot(), drawn: [], a: secAt(e.clientX) };
      try { $("rows").setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }
    // an empty spot: a point is added on release, unless the finger scrolled
    adrag = { mode: "add", tid: tid, k: k, x0: e.clientX, y0: e.clientY, moved: false, pid: e.pointerId, area: area };
  }
  function autoMove(e) {
    var d = adrag;
    if (!d || e.pointerId !== d.pid) return;
    if (!d.moved && Math.abs(e.clientX - d.x0) < 4 && Math.abs(e.clientY - d.y0) < 4) return;
    d.moved = true;
    if (d.mode === "draw" || d.mode === "band") { autoSweep(d, e); return; }
    if (d.mode !== "pt") return;
    var tr = C.find(data, "tracks", d.tid), lane = tr && laneOf(tr, d.k);
    if (!lane || !lane.p[d.i]) return;
    var area = document.querySelector('#rows .a-lane[data-t="' + d.tid + '"]') || d.area;
    var o = laneOpt(tr, d.k), q = lanePoint(area, o, e.clientX, e.clientY), p = lane.p.slice();
    var many = aMulti && aMulti.tid === d.tid && aMulti.k === d.k ? Object.keys(aMulti.set).map(Number).filter(function (i) { return d.orig[i]; }) : [];
    if (many.length > 1 && many.indexOf(d.i) >= 0) {             // the selected points move together
      var o0 = d.orig[d.i], dt = q[0] - o0[0], dp = lanePos(o, q[1]) - lanePos(o, o0[1]);
      many.sort(function (a, b) { return a - b; });
      var first = many[0], last = many[many.length - 1];
      var lo0 = first > 0 ? d.orig[first - 1][0] : 0, hi0 = last < d.orig.length - 1 ? d.orig[last + 1][0] : C.MAX_SEC;
      dt = clamp(dt, lo0 - d.orig[first][0], hi0 - d.orig[last][0]);
      p = d.orig.map(function (x) { return x.slice(); });
      many.forEach(function (i) { var x = d.orig[i]; p[i] = [Math.round((x[0] + dt) * 1e4) / 1e4, laneVal(o, lanePos(o, x[1]) + dp)].concat(x[2] ? [x[2]] : []); });
      put("tracks", Object.assign({}, tr, { auto: C.setLane(tr, d.k, { p: p }) }));
      renderLanesFast();
      return;
    }
    var lo = d.i > 0 ? p[d.i - 1][0] : 0, hi = d.i < p.length - 1 ? p[d.i + 1][0] : C.MAX_SEC;
    p[d.i] = [clamp(q[0], lo, hi), q[1]].concat(p[d.i][2] ? [p[d.i][2]] : []);
    put("tracks", Object.assign({}, tr, { auto: C.setLane(tr, d.k, { p: p }) }));
    renderLanesFast();
  }
  function autoUp(e) {
    var d = adrag;
    if (!d || e.pointerId !== d.pid) return;
    adrag = null;
    if (d.mode === "draw" || d.mode === "band") { autoSweepEnd(d); return; }
    if (d.mode === "add") {
      if (d.moved || e.type === "pointercancel") return;
      var tr = C.find(data, "tracks", d.tid), lane = tr && laneOf(tr, d.k), o = tr && laneOpt(tr, d.k);
      if (!tr) return;
      var p = lane ? lane.p.slice() : [];
      if (p.length >= C.MAX_PTS) { showToast(t("au.maxPts", { n: C.MAX_PTS })); return; }
      var q = lanePoint(d.area, o, e.clientX, e.clientY), i = 0;
      while (i < p.length && p[i][0] <= q[0]) i++;
      p.splice(i, 0, q);
      aSel = { tid: d.tid, k: d.k, i: i };
      setLaneOf(d.tid, d.k, { p: p });
      focusPoint();
      return;
    }
    if (d.moved && snapshot() !== d.before) {
      undoStack.push(d.before);
      if (undoStack.length > MAX_UNDO) undoStack.shift();
      redoStack = [];
      changed();
    } else renderRows();
    focusPoint();
  }
  // keys on a focused point: arrows move it, Delete removes it
  function autoKey(e, pt) {
    var area = pt.closest(".a-lane"), tid = area.getAttribute("data-t"), k = area.getAttribute("data-k");
    var tr = C.find(data, "tracks", tid), lane = tr && laneOf(tr, k), i = +pt.getAttribute("data-i");
    if (!lane || !lane.p[i]) return;
    var o = laneOpt(tr, k), p = lane.p.slice(), q = p[i].slice(), key = e.key;
    if (key === "Delete" || key === "Backspace") { e.preventDefault(); e.stopPropagation(); delPoint(tid, k, i); return; }
    var dv = key === "ArrowUp" ? 1 : key === "ArrowDown" ? -1 : 0, dt = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
    if (!dv && !dt) return;
    e.preventDefault(); e.stopPropagation();
    if (dv) q[1] = laneVal(o, lanePos(o, q[1]) + dv * (e.shiftKey ? 0.1 : 0.02));
    if (dt) {
      var sg = C.segAt(tmap(), q[0]), step = e.shiftKey ? C.barSec(sg.bpm, sg.sig) : C.beatSec(sg.bpm) / 4;
      var lo = i > 0 ? p[i - 1][0] : 0, hi = i < p.length - 1 ? p[i + 1][0] : C.MAX_SEC;
      q[0] = clamp(Math.round((q[0] + dt * step) * 1e4) / 1e4, lo, hi);
    }
    p[i] = q;
    aSel = { tid: tid, k: k, i: i };
    setLaneOf(tid, k, { p: p }, burst("au" + tid + k + i));
    focusPoint();
  }

  // ---------- 5c. Automation, fast (STUDIO-DAW D4) ----------
  var aMulti = null;               // { tid, k, set: { index: 1 } }: more selected points
  function multiHas(tid, k, i) { return !!(aMulti && aMulti.tid === tid && aMulti.k === k && aMulti.set[i]); }
  // Alt+drag draws the line where the pointer goes; Shift+drag selects the points in the time it covers
  function autoSweep(d, e) {
    var tr = C.find(data, "tracks", d.tid);
    if (!tr) return;
    var area = document.querySelector('#rows .a-lane[data-t="' + d.tid + '"]') || d.area, o = laneOpt(tr, d.k);
    if (d.mode === "band") {
      var b = secAt(e.clientX), a = Math.min(d.a, b), z = Math.max(d.a, b), lane = laneOf(tr, d.k);
      aMulti = { tid: d.tid, k: d.k, set: {} };
      (lane ? lane.p : []).forEach(function (q, i) { if (q[0] >= a && q[0] <= z) aMulti.set[i] = 1; });
      renderLanesFast();
      return;
    }
    var r = area.getBoundingClientRect(), h = area.clientHeight || 60;
    var sec = Math.max(0, (e.clientX - r.left) / zoom()), pos = 1 - (e.clientY - r.top - A_PAD) / Math.max(1, h - 2 * A_PAD);
    var last = d.drawn[d.drawn.length - 1];
    if (last && Math.abs(sec - last[0]) * zoom() < 6) return;          // one point every few pixels
    d.drawn.push([Math.round(sec * 1e4) / 1e4, laneVal(o, pos)]);
    var lane2 = laneOf(tr, d.k), xs = d.drawn.map(function (q) { return q[0]; });
    var a2 = Math.min.apply(null, xs), z2 = Math.max.apply(null, xs);
    var pts = (d.orig || (d.orig = lane2 ? lane2.p.map(function (q) { return q.slice(); }) : []))
      .filter(function (q) { return q[0] < a2 || q[0] > z2; }).concat(d.drawn).sort(function (x, y) { return x[0] - y[0]; });
    if (pts.length > C.MAX_PTS) pts = C.thinPoints(pts, 0.005, d.k);
    if (!lane2 && (tr.auto || []).length >= C.MAX_LANES) return;
    put("tracks", Object.assign({}, tr, { auto: C.setLane(tr, d.k, { p: pts }) }));
    renderLanesFast();
  }
  function autoSweepEnd(d) {
    if (d.mode === "draw" && snapshot() !== d.before) {
      var tr = C.find(data, "tracks", d.tid), lane = tr && laneOf(tr, d.k);
      if (lane && lane.p.length > 2) put("tracks", Object.assign({}, tr, { auto: C.setLane(tr, d.k, { p: C.thinPoints(lane.p, 0.004, d.k) }) }));
      undoStack.push(d.before);
      if (undoStack.length > MAX_UNDO) undoStack.shift();
      redoStack = [];
      changed();
      return;
    }
    renderRows();
    if (d.mode === "band" && aMulti) live(t("au.selN", { n: Object.keys(aMulti.set).length }));
  }
  // right-click on a point: the shape of the line after it
  function cyclePointShape(pt) {
    var area = pt.closest(".a-lane"), tid = area.getAttribute("data-t"), k = area.getAttribute("data-k");
    var tr = C.find(data, "tracks", tid), lane = tr && laneOf(tr, k), i = +pt.getAttribute("data-i");
    if (!lane || !lane.p[i]) return;
    var p = lane.p.map(function (q) { return q.slice(); }), sh = ((p[i][2] || 0) + 1) % C.PT_SHAPES.length;
    p[i] = sh ? [p[i][0], p[i][1], sh] : [p[i][0], p[i][1]];
    aSel = { tid: tid, k: k, i: i };
    setLaneOf(tid, k, { p: p });
    live(t("au.shape") + ": " + t(["au.sh0", "au.sh1", "au.sh2", "au.sh3"][sh]));
    focusPoint();
  }
  // the last touched effect slider gets a lane, shown under its track
  function armLane(key, u, i) {
    var tr = C.find(data, "tracks", key), x = tr && (tr.fx || []).filter(function (y) { return y.u === u; })[0];
    if (!x) return;
    var k = C.fxLaneKey(u, i);
    if (!laneOf(tr, k)) {
      if ((tr.auto || []).length >= C.MAX_LANES) { showToast(t("au.max", { n: C.MAX_LANES })); return; }
      var v = x.s[String(i)];
      if (v === undefined) { var o = laneOptions(tr).filter(function (y) { return y.k === k; })[0]; v = o ? staticVal(tr, o) : 0; }
      setLaneOf(key, k, { p: [[0, v]] });
    }
    prefs.auto[key] = true; prefs.autoSel[key] = k; savePrefs();
    renderRows();
    showToast(t("au.armed", { name: FX.nameOf(x.id) }));
  }
  // Writing moves while the song plays: touch (while moving, then back to
  // the lane), latch (from the first move to the stop), write (from the
  // start, the shown lane). arec: { "tid|k": { tid, k, from, pts, v, at, mode } }
  var arec = {};
  function amodeOf(tid) { return prefs.amode[tid] || "read"; }
  function capture(tid, k, v) {
    var m = amodeOf(tid);
    if (m === "read" || !playing || recording) return;
    var pos = position(), id = tid + "|" + k, r = arec[id];
    if (!r) r = arec[id] = { tid: tid, k: k, from: pos, pts: [], mode: m };
    r.pts.push([Math.round(pos * 1e4) / 1e4, v]);
    r.v = v; r.at = Date.now();
    hearNow(tid, k, v);
  }
  // what is moved is heard at once, over the lane that is playing
  function hearNow(tid, k, v) {
    var n = trackNodes[tid], tr = C.find(data, "tracks", tid);
    if (!n || !actx || !tr) return;
    var now = actx.currentTime;
    try {
      if (k === "vol" && n.ag) { n.ag.gain.cancelScheduledValues(0); n.ag.gain.setValueAtTime(C.dbToGain(v), now); }
      else if (k === "pan" && n.pan) { n.pan.pan.cancelScheduledValues(0); n.pan.pan.setValueAtTime(v / 100, now); }
      else if (n.chain && n.chain.parameters) {
        FX.autoParams(tr.fx, tr.auto).forEach(function (x) {
          if (x.lane.k !== k) return;
          var prm = n.chain.parameters.get("a" + x.k);
          if (prm) { prm.cancelScheduledValues(0); prm.setValueAtTime(v, now); }
        });
      }
    } catch (e) { /* a value the param refuses */ }
  }
  // each frame: latch and write keep writing the held value; touch lets go after a pause
  function autoTick() {
    if (!playing) return;
    var pos = position(), now = Date.now();
    Object.keys(arec).forEach(function (id) {
      var r = arec[id];
      if (r.mode === "touch") { if (now - r.at > 600) commitRec(id, r.pts.length ? r.pts[r.pts.length - 1][0] : pos); return; }
      var last = r.pts[r.pts.length - 1];
      if (!last || pos - last[0] >= 0.05) r.pts.push([Math.round(pos * 1e4) / 1e4, r.v]);
    });
  }
  // write mode: the shown lane of each such track records from the start
  function startWrite() {
    arec = {};
    tracks().forEach(function (tr) {
      if (amodeOf(tr.id) !== "write") return;
      var k = laneKey(tr), o = laneOpt(tr, k), lane = laneOf(tr, k), pos = position();
      var v = lane && lane.p.length ? C.autoValueAt(lane.p, pos) : staticVal(tr, o);
      arec[tr.id + "|" + k] = { tid: tr.id, k: k, from: pos, pts: [[Math.round(pos * 1e4) / 1e4, v]], v: v, at: Date.now(), mode: "write" };
    });
  }
  function commitRec(id, end) {
    var r = arec[id];
    delete arec[id];
    if (!r || !r.pts.length) return;
    var tr = C.find(data, "tracks", r.tid);
    if (!tr) return;
    var lane = laneOf(tr, r.k), to = Math.max(end, r.pts[r.pts.length - 1][0]);
    if (!lane && (tr.auto || []).length >= C.MAX_LANES) { showToast(t("au.max", { n: C.MAX_LANES })); return; }
    var p = C.recordInto(lane ? lane.p : [], C.thinPoints(r.pts, 0.003, r.k), r.from, to, r.mode !== "write", r.k);
    edit(function () { put("tracks", Object.assign({}, tr, { auto: C.setLane(tr, r.k, { p: p }) })); }, { live: !!playing });
    if (!prefs.auto[r.tid]) { prefs.auto[r.tid] = true; prefs.autoSel[r.tid] = r.k; savePrefs(); renderRows(); }
  }
  function commitAll() {
    var pos = playing ? position() : playhead;
    Object.keys(arec).forEach(function (id) { commitRec(id, pos); });
  }
  function touchedParam(key, u, i, v) { if (/^t/.test(key)) capture(key, C.fxLaneKey(u, i), v); }

  // ---------- 6. Pointer: clips, ruler, lanes ----------
  function secAt(clientX) {
    var view = $("view"), rect = view.getBoundingClientRect();
    return Math.max(0, (clientX - rect.left + view.scrollLeft - headW()) / zoom());
  }
  function laneAt(clientX, clientY) {
    var n = document.elementFromPoint(clientX, clientY);
    var row = n && n.closest ? n.closest(".row.track") : null;
    return row ? row.getAttribute("data-t") : "";
  }
  var drag = null;
  // a second tap or click on the same spot soon after the first (the rows
  // are drawn anew in between, so the browser's dblclick does not reach them)
  var lastTap = { at: 0, key: "", x: 0 };
  function twice(key, x) {
    var now = Date.now(), hit = lastTap.key === key && now - lastTap.at < 450 && Math.abs(x - lastTap.x) < 24;
    lastTap = hit ? { at: 0, key: "", x: 0 } : { at: now, key: key, x: x };
    return hit;
  }
  function onRowsDown(e) {
    if (e.button !== 0 || recording) return;
    var tkEl = e.target.closest && e.target.closest(".tk-lane");
    if (tkEl) { takeDown(e, tkEl); return; }
    var aEl = e.target.closest && e.target.closest(".a-lane");
    if (aEl) { autoDown(e, aEl); return; }
    var cEl = e.target.closest && e.target.closest(".clip");
    var lane = e.target.closest && e.target.closest(".lane");
    if (!lane) return;
    if (!cEl) {                                            // empty lane: select the track, move the playhead
      selTrack = lane.getAttribute("data-t");
      selClip = "";
      if (twice("l" + selTrack, e.clientX) && isInst(C.find(data, "tracks", selTrack))) { newMidiClip(selTrack, secAt(e.clientX)); return; }
      seek(snapP(secAt(e.clientX), prefs.snap));
      renderRows();
      return;
    }
    var c = C.find(data, "clips", cEl.getAttribute("data-c"));
    if (!c) return;
    e.preventDefault();
    var add = e.ctrlKey || e.metaKey, was = isSel(c.id);
    if (!add && !was) selectClip(c, false);                // a click on a clip of the selection keeps the selection (to move them all)
    else if (!was) selectClip(c, true);
    else setSel(selIds(), c.id);
    var rect = cEl.getBoundingClientRect(), edge = Math.min(10, rect.width / 4);
    var fh = e.target.closest && e.target.closest(".c-fh"), smh = e.target.closest && e.target.closest(".c-sm"), evh = e.target.closest && e.target.closest(".c-ev");
    var evNew = !evh && e.shiftKey && prefs.tenv && !C.isMidi(c) && c.lk !== 1;   // R5: Shift+click adds an envelope point
    var mode = evh || evNew ? "ev" : smh ? "sm" : fh ? (fh.classList.contains("in") ? "fi" : "fo") :
      e.altKey ? "slip" : e.clientX - rect.left < edge ? "l" : rect.right - e.clientX < edge ? "r" : "move";
    var ids = mode === "move" || mode === "slip" ? selIds() : [c.id];
    var orig = {};
    ids.forEach(function (id) { var x = C.find(data, "clips", id); if (x) orig[id] = x; });
    drag = { id: c.id, mode: mode, x0: e.clientX, y0: e.clientY, orig: c, all: orig, before: snapshot(), moved: false, pid: e.pointerId,
             copy: add && mode === "move", toggle: add && was, fresh: !was || add,
             lk: Object.keys(orig).some(function (id) { return orig[id].lk === 1; }),
             smI: smh ? +smh.getAttribute("data-i") : -1,      // R1: a locked clip stays (a Ctrl+drag copy may go)
             evI: evh ? +evh.getAttribute("data-i") : -1, rect: { top: rect.top, h: rect.height } };
    if (evNew) envNewAt(drag, e);
    try { $("rows").setPointerCapture(e.pointerId); } catch (err) {}
    renderRows();
  }
  // Ctrl+drag (D6): the selection stays and copies of it move
  function dragCopies(d) {
    var ids = Object.keys(d.all);
    if (allClips().length + ids.length > C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); d.copy = false; return; }
    var all = {}, map = {}, grp = {};
    ids.forEach(function (id) {
      var x = d.all[id], n = Object.assign({}, x, { id: C.newId("c", Math.random) });
      if (x.grp) { grp[x.grp] = grp[x.grp] || newGroup(); n.grp = grp[x.grp]; }
      put("clips", n); all[n.id] = n; map[id] = n.id;
    });
    d.all = all; d.id = map[d.id]; d.orig = all[d.id];
    selClip = d.id; selMore = { anchor: d.id, ids: {} };
    Object.keys(all).forEach(function (id) { if (id !== d.id) selMore.ids[id] = 1; });
  }
  function onRowsMove(e) {
    if (adrag) { autoMove(e); return; }
    if (!drag || e.pointerId !== drag.pid) return;
    var dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (!drag.moved && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
    if (drag.lk && !drag.copy) { if (!drag.told) { drag.told = true; showToast(t("ac.isLocked")); } return; }
    if (!drag.moved && drag.copy) dragCopies(drag);
    drag.moved = true;
    var o = drag.orig, src = C.isMidi(o) ? null : sourceOf(o.s), dur = src ? C.warpDur(o, src.dur) : 0, n, ds = dx / zoom();
    if (drag.mode === "move") {
      var at = snapP(o.at + ds, prefs.snap), shift = at - o.at, ids = Object.keys(drag.all);
      ids.forEach(function (id) { var x = drag.all[id]; shift = Math.max(shift, -x.at); });
      ids.forEach(function (id) {
        var x = C.moveClip(drag.all[id], drag.all[id].at + shift);
        if (id === drag.id && ids.length === 1) {
          var tid = laneAt(e.clientX, e.clientY);
          if (tid && isInst(C.find(data, "tracks", tid)) === C.isMidi(o)) x.t = tid;   // MIDI clips stay on instrument tracks, audio on audio tracks
        }
        put("clips", x);
        if (id === drag.id) n = x;
      });
    } else if (drag.mode === "slip") {
      Object.keys(drag.all).forEach(function (id) {
        var x = drag.all[id], sx = C.isMidi(x) ? null : sourceOf(x.s);
        put("clips", C.slip(x, ds, sx ? C.warpDur(x, sx.dur) : 0));
      });
      n = C.find(data, "clips", drag.id);
    } else if (drag.mode === "ev") {                                  // R5: an envelope point to the pointer
      n = envMoved(o, drag, e);
      if (n) put("clips", n);
    } else if (drag.mode === "sm") {                                  // R4: a stretch marker to the pointer (snapped)
      var at2 = snapP(secAt(e.clientX), prefs.snap);
      n = C.normClip(Object.assign({}, o, { sm: C.moveSm(o.sm || [], drag.smI, o.off + (at2 - o.at) * C.clipRate(o)) }));
      if (n) put("clips", n);
    } else if (drag.mode === "fi" || drag.mode === "fo") {
      var pos = snapP(secAt(e.clientX), prefs.snap);
      n = C.setFade(o, drag.mode, drag.mode === "fi" ? pos - o.at : C.clipEnd(o) - pos);
      put("clips", n);
    } else if (drag.mode === "l") {
      n = C.trimStart(o, snapP(o.at + ds, prefs.snap), dur);
      put("clips", n);
    } else {
      n = C.trimEnd(o, snapP(C.clipEnd(o) + ds, prefs.snap), dur);
      put("clips", n);
    }
    if (n) selTrack = n.t;
    renderLanesFast();
  }
  function onRowsUp(e) {
    if (adrag) { autoUp(e); return; }
    if (!drag || e.pointerId !== drag.pid) return;
    var d = drag; drag = null;
    if (!d.moved) {
      var c0 = C.find(data, "clips", d.id);
      if (d.mode === "sm" && c0 && c0.sm && twice("sm" + d.id + d.smI, e.clientX)) { smDel(c0, d.smI); return; }
      if (d.mode === "ev" && c0 && twice("ev" + d.id + d.evI, e.clientX)) { envDel(c0, d.evI); return; }
      if (d.toggle && c0) { toggleSel(c0); renderRows(); return; }
      if (!d.fresh && c0 && !(e.ctrlKey || e.metaKey)) { selectClip(c0, false); renderRows(); }
      if (twice("c" + d.id, e.clientX) && C.isMidi(c0)) { openRoll(d.id); return; }
      renderClipbar();
      return;
    }
    if (prefs.xf && (d.mode === "move" || d.mode === "l" || d.mode === "r")) {
      C.crossfades(projClips(), Object.keys(d.all).concat([d.id])).forEach(function (x) { put("clips", x); });
    }
    if (snapshot() !== d.before) {
      undoStack.push(d.before);
      if (undoStack.length > MAX_UNDO) undoStack.shift();
      redoStack = [];
      changed();
    }
  }
  var fastTimer = 0;
  function renderLanesFast() {
    if (fastTimer) return;
    fastTimer = requestAnimationFrame(function () { fastTimer = 0; renderRows(); });
  }

  var rdrag = null;
  function onRulerDown(e) {
    if (e.button !== 0) return;
    e.preventDefault();
    var rg = e.target.closest && e.target.closest(".rgn");
    if (rg && proj && proj.rg && proj.rg[+rg.getAttribute("data-i")]) {       // E4: drag a section
      var q = proj.rg[+rg.getAttribute("data-i")];
      rdrag = { x0: e.clientX, sec: +rg.getAttribute("data-i"), grab: secAt(e.clientX) - q.a, q: q, moved: false, pid: e.pointerId, to: null,
                copy: e.ctrlKey || e.metaKey || e.altKey };
      try { $("ruler").setPointerCapture(e.pointerId); } catch (err) {}
      return;
    }
    rdrag = { x0: e.clientX, a: secAt(e.clientX), moved: false, pid: e.pointerId,
              scrub: !playing && (e.altKey || (prefs.scrub && !e.shiftKey)) };   // R5: scrub (Alt+drag, or a drag with Scrub on)
    try { $("ruler").setPointerCapture(e.pointerId); } catch (err) {}
  }
  function onRulerMove(e) {
    if (!rdrag || e.pointerId !== rdrag.pid || !proj && !ensureProject()) return;
    if (!rdrag.moved && Math.abs(e.clientX - rdrag.x0) < 5) return;
    rdrag.moved = true;
    if (rdrag.sec != null) { rdrag.to = sectionDrop(rdrag, secAt(e.clientX)); renderRuler(); return; }
    if (rdrag.scrub) { var sp = Math.max(0, secAt(e.clientX)); scrubAt(sp); seek(sp); return; }
    var a = snapP(rdrag.a, prefs.snap), b = snapP(secAt(e.clientX), prefs.snap);
    if (b < a) { var x = a; a = b; b = x; }
    rdrag.loop = { on: b - a >= C.MIN_LEN, a: a, b: b };
    proj = Object.assign({}, proj, { loop: rdrag.loop });
    renderRuler();
  }
  function onRulerUp(e) {
    if (!rdrag || e.pointerId !== rdrag.pid) return;
    var d = rdrag; rdrag = null;
    if (d.sec != null) {
      if (!d.moved) { seek(d.q.a); return; }
      renderRuler();
      if (d.to != null) arrangeSection({ k: d.copy || e.ctrlKey || e.metaKey || e.altKey ? "copy" : "move", a: d.q.a, b: d.q.b, to: d.to }, regionName(d.q, d.sec));
      return;
    }
    if (!d.moved) { seek(snapP(d.a, prefs.snap)); return; }
    if (d.scrub) return;
    proj = C.find(data, "projects", proj.id);
    if (d.loop) setProject({ loop: d.loop });
  }
  function onRulerKey(e) {
    var pos = playing ? position() : playhead, sg = C.segAt(tmap(), pos);
    var step = e.shiftKey ? C.barSec(sg.bpm, sg.sig) : C.beatSec(sg.bpm);
    if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); seek(Math.max(0, pos - step)); }
    else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); seek(pos + step); }
  }

  // ---------- 7. Engine ----------
  var actx = null, masterGain = null, analyser = null, abOut = null, trackNodes = {};
  var FX = null;                 // effects (fx.js)
  var Remote = null;             // Studio Remote (remote.js)
  var fxLat = 0;                 // seconds the effects delay what is heard
  var fxFail = false;
  var playing = null;            // { t0, from, loop, passes, ... } while playing
  var recording = false;
  var tickTimer = null, rafId = 0;

  function audio() {
    try {
      if (!actx) {
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        pmOn = phoneMode();                       // PHONE-1: fixed for the context's life (a worklet once loaded stays)
        actx = new AC({ latencyHint: pmOn ? "playback" : "interactive" });   // PHONE-2: a larger buffer on a phone (no live effects to hear sooner)
        masterGain = actx.createGain();
        analyser = actx.createAnalyser();
        analyser.fftSize = 1024;
        abOut = actx.createGain();       // E7: the mix, silent while the reference is heard (A/B)
        masterGain.connect(analyser);
        analyser.connect(abOut); abOut.connect(actx.destination);
        applyOutput();
      }
      return actx;
    } catch (e) { return null; }
  }
  function resume() { try { if (actx && actx.state === "suspended") return actx.resume(); } catch (e) {} return Promise.resolve(); }

  // Track nodes: clip sources → effects → tap → (automation gain) → track
  // gain → pan → master. The tap is the track after its effects and
  // before its fader: what a sidechain key hears.
  // A track whose effects delay it less than the slowest track's has its
  // clips started later by the difference (nodes[id].shift, seconds), so
  // all tracks stay in time; the faders all hear their audio `late`
  // seconds after it was scheduled. Returns the largest delay (samples).
  // extraFor(tr, shift): an export's MIDI and transport for the track's chain (fx.js insert)
  // only (G-S2, offline): the one track heard, as if soloed
  // D10: a dry render (stems without effects) keeps of each chain only what
  // makes the sound: the MIDI effects and the instrument.
  function dryFx(list) { var x = FX.instrumentOf(list); return x ? list.slice(0, list.indexOf(x) + 1) : []; }
  function dryTracks() { return tracks().map(function (tr) { return Object.assign({}, tr, { fx: dryFx(tr.fx) }); }); }
  // D8: brOut (offline) = { track id: [L, R] } a track's sound through its
  // live orOS Bridge slot; live, the tracks brlive.js streams. Such a
  // track runs only the effects after the slot; its clips and notes went
  // into the plugin already.
  function brFx(tr, offline, brOut) {
    if (offline ? fzBuf(tr) : liveFz(tr)) return [];   // FRZ-1: frozen, its sound comes from the file (LITE-1: or prepared on this device)
    var b = C.bridgeSlot(tr.fx);
    if (!b || !(offline ? brOut && brOut[tr.id] : BL && BL.active(tr.id))) return null;
    return tr.fx.slice(b.k + 1);
  }
  function buildTracks(a, out, nodes, offline, extraFor, only, dry, brOut) {
    var trs = dry ? dryTracks() : tracks(), sr = a.sampleRate, lat = {}, rt = C.routing(trs);
    var aud = C.audibleIn(only ? trs.map(function (x) { return Object.assign({}, x, { solo: x.id === only, mute: x.id === only ? false : x.mute }); }) : trs, rt);
    var fzOf = function (tr) { if (dry) return null; if (!offline) return liveFz(tr); var b = fzBuf(tr); return b ? { buf: b, fz: tr.fz } : null; };
    trs.forEach(function (tr) { lat[tr.id] = fzOf(tr) ? 0 : FX.isReady(a, [tr.fx]) ? FX.chainLatency(tr.fx, sr) : 0; });   // FRZ-1: the frozen sound has its delay cut already
    var pl = C.paths(trs, rt, lat), max = pl.max;
    // D0 folders: a track plays into its folder's input (the folder's
    // effects, fader and pan), a top track into `out`; so the nodes are
    // made first and wired after
    trs.forEach(function (tr) {
      var g = a.createGain(), pn = a.createStereoPanner ? a.createStereoPanner() : null, tap = a.createGain(), ag = null;
      g.gain.value = staticGain(tr, aud);
      if (C.activeLane(tr, "vol")) { ag = a.createGain(); tap.connect(ag); ag.connect(g); } else tap.connect(g);
      var wd = widthNode(a, tr, g);
      if (pn) { pn.pan.value = tr.pan / 100; wd.connect(pn); }
      var shift = (max - pl.path[tr.id]) / sr, up = rt.par[tr.id] ? pl.path[rt.par[tr.id]] : 0;
      var post = dry ? null : brFx(tr, offline, brOut);
      var chain = FX.insert(a, tr.id, post || tr.fx, tap, offline, tr.auto, extraFor ? extraFor(tr, shift) : null), meter = null;
      if (!offline && a.createAnalyser) {             // the track's level, for Studio Remote
        meter = a.createAnalyser(); meter.fftSize = 2048;   // D7: long enough for the tuner's low notes
        (pn || wd).connect(meter);
      }
      // not a DelayNode: Chromium drops a DelayNode's tail once its source has ended
      // nx: a NULL instrument in the chain plays the notes (as MIDI), else the built-in sound
      // late: when the fader hears what was scheduled (the folders' chains come after it)
      nodes[tr.id] = { id: tr.id, gain: g, pan: pn, tap: tap, ag: ag, chain: chain, input: chain || tap, meter: meter, wd: wd,
                       out: pn || wd, shift: shift, late: (max - up) / sr, inst: instOf(tr), nx: !!(chain && nxOf(tr)), smp: smpOf(tr),
                       sends: [], takes: {}, br: !!post, fz: null, fzr: null, lz: null };
      var lf = fzOf(tr);
      if (lf && lf.lz) nodes[tr.id].lz = lf.lz;          // PHONE-2: prepared here, played piece by piece
      else if (lf) { nodes[tr.id].fz = lf.buf; nodes[tr.id].fzr = lf.fz; }
    });
    trs.forEach(function (tr) {
      var n = nodes[tr.id], p = rt.par[tr.id];
      n.out.connect(p && nodes[p] ? nodes[p].input : out);
      // sends: pre = after the effects, before the fader; else after the pan
      (rt.snd[tr.id] || []).forEach(function (q) {
        var to = nodes[q.to];
        if (!to) return;
        var sg = a.createGain(), sp = a.createStereoPanner ? a.createStereoPanner() : null;
        sg.gain.value = aud[tr.id] ? C.dbToGain(q.vol) : 0;
        (q.pre ? n.tap : n.out).connect(sg);
        if (sp) { sp.pan.value = q.pan / 100; sg.connect(sp); sp.connect(to.input); } else sg.connect(to.input);
        n.sends.push({ to: q.to, g: sg, p: sp, q: q });
      });
    });
    // take FX: one chain per clip, into its track's input
    if (!dry) projClips().forEach(function (c) {
      var n = nodes[c.t];
      if (!n || n.br || C.isMidi(c) || !c.fx || !c.fx.length) return;
      var k = FX.insert(a, "k" + c.id, c.fx, n.input, offline, null, extraFor ? extraFor(null, n.shift, c) : null);
      if (k) n.takes[c.id] = k;
    });
    wireKeys(trs, nodes);
    return max;
  }
  // Width (D0, REAPER's track width): 100 % leaves the sides alone, 0 %
  // is mono, 200 % doubles the sides. L' = L·(1+w)/2 + R·(1-w)/2.
  function widthNode(a, tr, from) {
    if (!isFinite(tr.w) || tr.w === 100 || !a.createChannelSplitter) return from;
    var w = tr.w / 100, sp = a.createChannelSplitter(2), mg = a.createChannelMerger(2);
    var ll = a.createGain(), rr = a.createGain(), lr = a.createGain(), rl = a.createGain();
    ll.gain.value = rr.gain.value = (1 + w) / 2; lr.gain.value = rl.gain.value = (1 - w) / 2;
    from.connect(sp);
    sp.connect(ll, 0); sp.connect(rl, 0); sp.connect(rr, 1); sp.connect(lr, 1);
    ll.connect(mg, 0, 0); lr.connect(mg, 0, 0); rr.connect(mg, 0, 1); rl.connect(mg, 0, 1);
    return mg;
  }
  // Sidechain: each key input gets its track's tap (no loops, see C.keyPlan)
  function wireKeys(trs, nodes) {
    var plan = C.keyPlan(trs);
    trs.forEach(function (tr) {
      var n = nodes[tr.id];
      if (!n || !n.chain) return;
      FX.keyInputs(tr.fx).forEach(function (k) {
        if (plan[tr.id] && plan[tr.id][k.sc] && nodes[k.sc]) { try { nodes[k.sc].tap.connect(n.chain, 0, k.input); } catch (e) {} }
      });
    });
  }
  // With a volume lane the fader's own value gives way to the lane (mute and solo still count).
  // aud: C.audibleIn (mute and solo through the folders); ph: the phase is flipped
  function staticGain(tr, aud) {
    var sign = tr.ph === 1 ? -1 : 1;
    if (!aud[tr.id]) return 0;
    return sign * (C.activeLane(tr, "vol") ? 1 : C.dbToGain(tr.vol));
  }
  // master → its effects → `to`; returns the effects' delay (samples)
  function routeMaster(a, from, to, offline, nodes, extra, dry) {
    try { from.disconnect(); } catch (e) {}
    var n = dry ? null : FX.insert(a, "master", proj.fx, to, offline, null, extra);
    from.connect(n || to);
    if (n && nodes) FX.keyInputs(proj.fx).forEach(function (k) {
      if (nodes[k.sc]) { try { nodes[k.sc].tap.connect(n, 0, k.input); } catch (e) {} }
    });
    return n ? FX.chainLatency(proj.fx, a.sampleRate) : 0;
  }
  // Automation of project time from..to, which plays from context time
  // `start`: volume and pan where the faders hear it, effect sliders
  // where their chain does. `first`: drop what an earlier play left.
  function schedAuto(a, nodes, from, to, start, first) {
    tracks().forEach(function (tr) {
      var n = nodes[tr.id];
      if (!n) return;
      var vl = C.activeLane(tr, "vol"), pl = C.activeLane(tr, "pan");
      if (vl && n.ag) rampParam(a, n.ag.gain, C.autoEvents(vl.p, from, to), start + n.late, function (v) { return C.dbToGain(v); }, first, true);
      if (pl && n.pan) rampParam(a, n.pan.pan, C.autoEvents(pl.p, from, to), start + n.late, function (v) { return v / 100; }, first, false);
      if (n.chain && n.chain.parameters) FX.autoParams(tr.fx, tr.auto).forEach(function (x) {
        var prm = n.chain.parameters.get("a" + x.k);
        if (prm) rampParam(a, prm, C.autoEvents(x.lane.p, from, to), start + n.shift, function (v) { return v; }, first, false);
      });
    });
  }
  function rampParam(a, prm, ev, t0, conv, first, expo) {
    if (!ev.length) return;
    try {
      if (first) { prm.cancelScheduledValues(0); prm.setValueAtTime(conv(ev[0].v), a.currentTime); }
      // Volume (expo): even in dB. The lane's floor (-60 dB) is silence, which an
      // exponential ramp cannot reach, so ramps run to or from -60 dB and the
      // value drops to 0 where the lane rests at the floor.
      ev.forEach(function (x, i) {
        var v = conv(x.v), at = t0 + x.at, nx = ev[i + 1], q = expo ? Math.max(v, 1e-3) : v;
        if (!x.ramp || i === 0) prm.setValueAtTime(q, at);
        else if (expo) prm.exponentialRampToValueAtTime(q, at);
        else prm.linearRampToValueAtTime(v, at);
        if (expo && v === 0 && !(nx && nx.ramp && conv(nx.v) > 0)) prm.setValueAtTime(0, at);
      });
    } catch (e) { /* a value the param refuses: the lane is skipped */ }
  }
  // every chain that must be loaded before the song plays: the tracks', the take FX, the master's
  function fxChains() {
    return tracks().map(function (tr) { return tr.fx; })
      .concat(projClips().filter(function (c) { return !C.isMidi(c) && c.fx && c.fx.length; }).map(function (c) { return c.fx; }))
      .concat(proj ? [proj.fx] : []);
  }
  function updateMix() {
    if (!actx || !proj) return;
    masterGain.gain.setTargetAtTime(C.dbToGain(proj.vol), actx.currentTime, 0.01);
    var trs = tracks(), aud = C.audibleIn(trs, C.routing(trs));
    trs.forEach(function (tr) {
      var n = trackNodes[tr.id];
      if (!n) return;
      n.gain.gain.setTargetAtTime(staticGain(tr, aud), actx.currentTime, 0.01);
      if (n.pan && !C.activeLane(tr, "pan")) n.pan.pan.setTargetAtTime(tr.pan / 100, actx.currentTime, 0.01);
      n.sends.forEach(function (x) {
        var q = (tr.snd || []).filter(function (y) { return y.to === x.to; })[0];
        if (!q) { x.g.gain.setTargetAtTime(0, actx.currentTime, 0.01); return; }
        x.g.gain.setTargetAtTime(aud[tr.id] ? C.dbToGain(q.vol) : 0, actx.currentTime, 0.01);
        if (x.p) x.p.pan.setTargetAtTime(q.pan / 100, actx.currentTime, 0.01);
      });
    });
  }

  // One clip, from project time `a` to `b`, starting at context time `when`.
  // D0: playrate (c.r: the pitch moves with it until the D1 stretch), loop
  // (lp: the source repeats), reverse (rv: the reversed file, off counts
  // from its end), the clip's pan, shaped fades and its take FX (n.takes,
  // made in buildTracks), else `out`.
  function scheduleClip(a, c, from, to, when, out, list, takes) {
    var buf = srcBuf(c);                            // R8: with its spectral edits
    if (!buf || c.mu === 1) return;                 // R1: a muted clip is not heard
    if (c.rv === 1) buf = reversed(a, c.s, buf);
    var s = Math.max(from, c.at), e = Math.min(to, C.clipEnd(c));
    if (e - s <= 0.0005) return;
    var at = when + (s - from), x0 = s - c.at, x1 = e - c.at, now = a.currentTime;
    if (at < now) { x0 += now - at; at = now; }
    if (x1 - x0 <= 0.0005) return;
    var rate = C.clipRate(c), off = C.srcPos(c, x0, C.warpDur(c, buf.duration));
    // D1: pitch kept (pp) or moved (st) through the stretched copy, once it is made
    var sb = stretchNeeded(c) ? stretchedBuf(c) : null;
    if (sb) {
      if (c.pp === 1) { off = off / rate; rate = 1; }
      buf = sb;
    }
    if (c.lp !== 1 && off >= buf.duration) return;
    var src = a.createBufferSource(), g = a.createGain(), cg = C.dbToGain(c.gain), dest = (takes && takes[c.id]) || out, pn = null;
    src.buffer = buf;
    if (rate !== 1) src.playbackRate.value = rate;
    if (c.lp === 1) { src.loop = true; src.loopStart = 0; src.loopEnd = buf.duration; }
    clipFades(g, c, cg, x0, x1, at);
    if (c.pan && a.createStereoPanner) { pn = a.createStereoPanner(); pn.pan.value = c.pan / 100; }
    src.connect(g);
    if (pn) { g.connect(pn); pn.connect(dest); } else g.connect(dest);
    src.start(at, off);
    src.stop(at + (x1 - x0));
    src.end = at + (x1 - x0);
    if (list) list.push(src);
  }
  // The gain of a clip from x0 to x1 (seconds into it), from context time
  // `at`: linear fades as ramps, shaped ones as curves.
  function clipFades(g, c, cg, x0, x1, at) {
    if (c.ev && c.ev.length && x1 - x0 > 1e-4) {      // R5: the volume envelope, the gain and the fades as one curve
      var cv = C.gainCurve(c, x0, x1, Math.max(2, Math.min(16384, Math.ceil((x1 - x0) * 200))));
      try { g.gain.setValueCurveAtTime(cv, at, x1 - x0); return; } catch (e) { g.gain.setValueAtTime(cv[0], at); return; }
    }
    g.gain.setValueAtTime(C.fadeGainAt(c, x0) * cg, at);
    var seg = function (u0, u1) {                    // the fade from u0 to u1 (clip seconds)
      if (u1 - u0 <= 1e-4) return;
      var n = 48, cv = new Float32Array(n);
      for (var i = 0; i < n; i++) cv[i] = cg * C.fadeGainAt(c, u0 + (u1 - u0) * i / (n - 1));
      try { g.gain.setValueCurveAtTime(cv, at + (u0 - x0), u1 - u0); }
      catch (e) { g.gain.linearRampToValueAtTime(cv[n - 1], at + (u1 - x0)); }
    };
    var fiEnd = c.fi > 0 && x0 < c.fi ? Math.min(c.fi, x1) : x0;
    if (fiEnd > x0) {
      if (!c.fis || c.fis === "lin") g.gain.linearRampToValueAtTime(cg * C.fadeGainAt(c, fiEnd), at + (fiEnd - x0));
      else seg(x0, fiEnd);
    }
    if (c.fo > 0 && x1 > c.len - c.fo) {
      var foStart = Math.max(fiEnd + 2e-4, x0, c.len - c.fo);
      if (x1 - foStart <= 1e-4) return;
      if (!c.fos || c.fos === "lin") {
        g.gain.setValueAtTime(cg * C.fadeGainAt(c, foStart), at + (foStart - x0));
        g.gain.linearRampToValueAtTime(cg * C.fadeGainAt(c, x1), at + (x1 - x0));
      } else seg(foStart, x1);
    }
  }
  // ---------- Stretch (D1): clip.pp keeps the pitch at a playrate, clip.st moves it ----------
  // stretched[key] = { buf } when made, { p } while it is made, { err } when it failed
  // (the clip then plays as before: its pitch moves with the rate).
  // D9: two copies per key, the fast one ("f", made for playing while one
  // edits) and the full one (made for Export and measuring); playing takes
  // the full one when it is there.
  var stretched = {};
  function stretchNeeded(c) { return !C.isMidi(c) && ((c.pp === 1 && C.clipRate(c) !== 1) || !!c.st || !!(c.sm && c.sm.length) || !!(c.ep && c.ep.length)); }   // R4: stretch markers too; R5: the pitch envelope
  function stretchKey(c, fast) { return c.s + "|" + (c.rv === 1 ? 1 : 0) + "|" + (c.pp === 1 ? C.clipRate(c) : 1) + "|" + (c.st || 0) + "|" + (c.fm === 1 && (c.st || c.ep) ? 1 : 0) + (c.sm ? "|w" + JSON.stringify(c.sm) : "") + (c.ep ? "|e" + JSON.stringify(c.ep) : "") + (c.sp ? "|s" + JSON.stringify(c.sp) : "") + (fast ? "|f" : ""); }
  function stretchedBuf(c) {
    var x = stretched[stretchKey(c)], y = stretched[stretchKey(c, true)];
    return (x && x.buf) || (y && y.buf) || null;
  }
  function stretchApi() {
    if (window.StudioStretch) return Promise.resolve(window.StudioStretch);
    return new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = "stretch.js";
      sc.onload = function () { if (window.StudioStretch) res(window.StudioStretch); else rej(new Error("stretch")); };
      sc.onerror = function () { rej(new Error("stretch")); };
      document.head.appendChild(sc);
    });
  }
  // makes every stretched copy the project's clips need → Promise<true when any was made>
  // (full: the full quality, for Export and measuring; else the fast copy,
  // unless the full one is there already)
  // R8: a clip's spectral edits make a copy of its file (made here, kept in
  // memory, keyed by the edits): playback, the stretched copies and every
  // render read it instead of the file
  var spBufs = {};
  function spKey(c) { return c.s + "|" + JSON.stringify(c.sp); }
  function srcBuf(c) {
    var b = buffers[c.s];
    if (!b || !c.sp) return b;
    var x = spBufs[spKey(c)];
    return x && x.buf && x.from === b ? x.buf : b;
  }
  function ensureSpectral() {
    var a = audio(), need = projClips().filter(function (c) { var x = c.sp && buffers[c.s] && spBufs[spKey(c)]; return c.sp && buffers[c.s] && !(x && x.from === buffers[c.s]); });
    if (!need.length || !a) return Promise.resolve(false);
    return lazyScript("spectral.js", "StudioSpectral").then(function (SP) {
      need.forEach(function (c) {
        var b = buffers[c.s], k = spKey(c), chans = [];
        if ((spBufs[k] || {}).from === b) return;
        for (var ch = 0; ch < b.numberOfChannels; ch++) chans.push(b.getChannelData(ch));
        var out = SP.apply(chans, b.sampleRate, c.sp), nb = a.createBuffer(b.numberOfChannels, b.length, b.sampleRate);
        out.forEach(function (d, ch) { nb.copyToChannel(d, ch); });
        spBufs[k] = { from: b, buf: nb };
      });
      return true;
    }, function () { return false; });
  }
  function ensureStretch(full) {
    return ensureSpectral().then(function (sp) { return ensureStretch0(full).then(function (made) { return made || sp; }); });
  }
  function ensureStretch0(full) {
    var a = audio(), made = false, jobs = [], fast = full !== true;
    projClips().forEach(function (c) {
      if (!stretchNeeded(c) || !buffers[c.s]) return;
      if (fast && (stretched[stretchKey(c)] || {}).buf) return;
      var k = stretchKey(c, fast), x = stretched[k];
      if (x && (x.buf || x.err)) return;
      if (x && x.p) { jobs.push(x.p); return; }
      var src = c.rv === 1 && a ? reversed(a, c.s, srcBuf(c)) : srcBuf(c);
      var p = stretchApi().then(function (SS) { return (c.sm || c.ep) && SS.renderWarp ?                  // R4: through the stretch markers; R5: the pitch envelope
        SS.renderWarp(src, C.pitchSegs(C.warpSegs(c.sm, src.duration), c.ep, C.warpDur(c, src.duration), c.st || 0), C.warpDur(c, src.duration), c.pp === 1 ? C.clipRate(c) : 1, c.st || 0, { fast: fast, formants: c.fm === 1 }) :
        SS.render(src, c.pp === 1 ? C.clipRate(c) : 1, c.st || 0, { fast: fast, formants: c.fm === 1 }); })
        .then(function (b) { stretched[k] = { buf: b }; made = true; }, function () { stretched[k] = { err: true }; });
      stretched[k] = { p: p };
      jobs.push(p);
    });
    return Promise.all(jobs).then(function () { return made; });
  }
  // A source's samples back to front (made once per file, any context can play it)
  var revCache = {};
  function reversed(a, sid, buf) {
    var r = revCache[sid];
    if (r && r.from === buf) return r.buf;
    var out = a.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
    for (var ch = 0; ch < buf.numberOfChannels; ch++) {
      var x = buf.getChannelData(ch), y = out.getChannelData(ch), n = x.length;
      for (var i = 0; i < n; i++) y[i] = x[n - 1 - i];
    }
    revCache[sid] = { from: buf, buf: out };
    return out;
  }
  function scheduleClick(a, when, accent) {
    var o = a.createOscillator(), g = a.createGain(), v = Math.pow(prefs.mvol / 100, 1.5) * 0.6;
    o.frequency.value = accent ? 1600 : 1000;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(v, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    o.connect(g); g.connect(analyser || a.destination);
    o.start(when); o.stop(when + 0.06);
    return o;
  }

  // Passes: one straight run from `from` (to the loop end or the song
  // end), then one per loop round. Each pass maps project time to the
  // context clock; clips and clicks are scheduled LOOKAHEAD ahead.
  // MIDI clips become one list of notes (scheduled one by one, like the clicks).
  function newPass(from, to, ctxStart) {
    var pending = projClips().filter(function (c) { return !C.isMidi(c) && C.clipEnd(c) > from && c.at < to; })
      .sort(function (x, y) { return x.at - y.at; });
    return { from: from, to: to, start: ctxStart, end: ctxStart + (to - from), pending: pending, notes: withCc(passNotes(from, to), from, to),
             beat: Math.ceil(C.beatAtSec(tmap(), from) - 1e-9) };
  }
  function passNotes(from, to) {
    var out = [];
    projClips().forEach(function (c) {
      if (!C.isMidi(c) || c.mu === 1 || C.clipEnd(c) <= from || c.at >= to) return;
      C.clipNotes(c, from, to).forEach(function (q) { q.t = c.t; out.push(q); });
    });
    return out.sort(function (x, y) { return x.at - y.at || x.p - y.p; });
  }
  // STUDIO-DAW D5: the clips' controller moves (C.clipCc) among the notes,
  // in time order; they reach NULL instruments (the built-in sounds play
  // the sustain pedal through the notes' lengths)
  function passCc(from, to) {
    var out = [];
    projClips().forEach(function (c) {
      if (!C.isMidi(c) || c.mu === 1 || !c.cc || C.clipEnd(c) <= from || c.at >= to) return;
      C.clipCc(c, from, to).forEach(function (q) { q.t = c.t; out.push(q); });
    });
    return out;
  }
  function withCc(notes, from, to) {
    var cc = passCc(from, to);
    return cc.length ? notes.concat(cc).sort(function (x, y) { return x.at - y.at || (x.cc ? 0 : 1) - (y.cc ? 0 : 1); }) : notes;
  }
  // one note on its track's instrument; `when` = context time of project time `from`
  function scheduleNote(a, q, from, when, n, list) {
    if (q.cc) { if (n.nx) FX.midi(n.id, noteMidi(q, from, when, a.currentTime)); return; }
    if (n.nx) { FX.midi(n.id, noteMidi(q, from, when, a.currentTime)); return; }
    var at = when + (q.at - from), dur = q.end - q.at, now = a.currentTime;
    if (at < now) { dur -= now - at; at = now; }
    if (dur <= 0.002) return;
    var si = n.smp ? SND.get(n.smp) : null;
    var h = si ? SFZ.playNote(a, n.input, si, q.p, q.v, at, dur, q.g) : M.playNote(a, n.input, n.inst, q.p, q.v, at, dur, q.g);
    if (list) list.push(h);
  }
  // a note as MIDI for a NULL instrument (channel 10, the drums' channel):
  // [[at, status, note, velocity], ...] on the audio clock. A note that
  // began before `from` is not struck again (a drum hit is its start);
  // the clip's gain and fades scale the velocity.
  function noteMidi(q, from, when, now) {
    if (q.cc) return q.s < from - 1e-6 ? [] : [[Math.max(now, when + (q.at - from))].concat(q.cc)];
    var v = Math.round(q.v * q.g);
    if (q.s < from - 1e-6 || v < 1) return [];
    var at = Math.max(now, when + (q.at - from)), off = Math.max(at + 0.001, when + (q.end - from));
    v = Math.min(127, v);
    return [[at, 0x99, q.p, v], [off, 0x89, q.p, 0]];
  }
  function transport(pos) { return { playing: true, tempo: proj.bpm, num: proj.sig, denom: 4, position: pos }; }
  // P3 (NULL Spectral Edit, C35): a take FX plays in its clip's time as in
  // REAPER, where its position is the source's seconds / the playrate
  function clipTransport(c, pos) { return Object.assign(transport(pos), { position: c.off / C.clipRate(c) + (pos - c.at) }); }
  // every chain's transport starts (or jumps to `pos`) where its audio is heard from
  function timeAt(nodes, start, pos) {
    var late = 0;
    tracks().forEach(function (tr) {
      var n = nodes[tr.id];
      if (!n) return;
      late = n.late;
      FX.setTimeAt(tr.id, start + n.shift, transport(pos));
      Object.keys(n.takes || {}).forEach(function (cid) {
        var c = C.find(data, "clips", cid);
        if (c) FX.setTimeAt("k" + c.id, start + n.shift, clipTransport(c, pos));
      });
    });
    FX.setTimeAt("master", start + late, transport(pos));
  }
  function play(fromSec, opts) {
    opts = opts || {};
    var a = audio();
    if (!a) { showToast(t("toast.noAudio")); return false; }
    if (!proj) return false;
    // D8: a plugin live through orOS Bridge: its first moments are rendered before the song starts
    if (!opts.bl && tracks().some(function (tr) { return !!C.bridgeSlot(tr.fx); })) {
      stopNodes();
      var pidB = proj.id, myB = ++blStart;
      blStatus(true);
      var lpB = !opts.noLoop && proj.loop.on && fromSec < proj.loop.b ? proj.loop : null;
      blPrime(fromSec, a.sampleRate, lpB ? lpB.b : Math.max(songLen(), fromSec + 1) + 30, !!lpB).then(function (ok) {
        blStatus(false);
        if (myB !== blStart || !proj || proj.id !== pidB || recording) return;
        play(fromSec, Object.assign({}, opts, { bl: ok ? 1 : -1 }));
      });
      return true;
    }
    stopNodes();
    if (pmOn && !opts.pm) {                          // PHONE-1: the effects are prepared first
      var need = pmNeed();
      if (need.dry.length && !pmWarned[proj.id]) { pmWarned[proj.id] = 1; showToast(t("pm.dry", { list: need.dry.join(", ") })); }
      if (need.ids.length) {
        resume();
        var go = Object.assign({}, opts, { pm: 1 });
        pmPrep(need.ids, function () { play(fromSec, go); });
        return true;
      }
    }
    resume();
    masterGain.gain.value = C.dbToGain(proj.vol);
    trackNodes = {};
    var chains = fxChains();
    if (!pmOn && !FX.isReady(a, chains) && !fxFail) {   // PHONE-1: never into the live context on a phone
      var pid = proj.id;                          // plays dry until the effects are loaded
      FX.ensure(a, chains).then(function () {
        if (playing && !recording && proj && proj.id === pid) replayIfPlaying();
      }, function () { fxFail = true; showToast(t("toast.noFx")); });
    }
    if (projClips().some(function (c) { return (stretchNeeded(c) && buffers[c.s] && !stretchedBuf(c) && !(stretched[stretchKey(c, true)] || {}).err) || (c.sp && buffers[c.s] && srcBuf(c) === buffers[c.s]); })) {
      var pid3 = proj.id;                         // plays with the pitch moving until the stretched copies are made
      ensureStretch().then(function (made) { if (made && playing && !recording && proj && proj.id === pid3) replayIfPlaying(); });
    }
    if (tracks().some(function (tr) { return tr.fz && !fzBufs[tr.fz.path]; })) {
      var pid4 = proj.id;                         // FRZ-1: the chain plays until the frozen sound is read
      ensureFrozen().then(function (made) { if (made && playing && !recording && proj && proj.id === pid4) replayIfPlaying(); });
    }
    var smps = projSmps();
    if (!SND.isReady(smps)) {
      var pid2 = proj.id;                         // the built-in sound plays until the instrument is here
      loadSmps(a, smps, function () { if (playing && !recording && proj && proj.id === pid2) replayIfPlaying(); }, true);
    }
    liteGc();
    var lat = buildTracks(a, masterGain, trackNodes, false);
    lat += routeMaster(a, masterGain, analyser, false, trackNodes);
    fxLat = lat / a.sampleRate;
    // PERF-V (Chris's PC test 2026-12-14): a frozen track's chains (its own
    // and its clips' take effects) go too, or they kept running unheard
    var fzIds = {};
    tracks().forEach(function (tr) { if (liveFz(tr)) fzIds[tr.id] = 1; });           // LITE-1: a prepared track too
    FX.prune(tracks().filter(function (tr) { return !fzIds[tr.id]; }).map(function (tr) { return tr.id; }).concat(["master"])
      .concat(projClips().filter(function (c) { return c.fx && c.fx.length && !fzIds[c.t]; }).map(function (c) { return "k" + c.id; })));
    var loop = !opts.noLoop && proj.loop.on && fromSec < proj.loop.b ? proj.loop : null;
    var end = loop ? loop.b : Math.max(songLen(), opts.open ? C.MAX_SEC : 0);
    if (!loop && fromSec >= end) { if (opts.open) end = C.MAX_SEC; else fromSec = 0; }
    var t0 = a.currentTime + 0.06 + (opts.delay || 0);        // R3: a count-in plays its clicks first
    playing = { t0: t0, loop: loop, passes: [newPass(fromSec, end, t0)], sources: [], clicks: [], bl: opts.bl === 1 };
    (opts.cin || []).forEach(function (q) { playing.clicks.push(scheduleClick(a, t0 - q.dt, q.accent)); });
    ldRun(true);
    timeAt(trackNodes, t0, fromSec);
    schedAuto(a, trackNodes, fromSec, end, t0, true);
    refStart(t0, fromSec);                                                       // E7
    if (projClips().some(function (c) { return !C.isMidi(c) && state[c.s] !== "ok"; })) showToast(t("toast.missing"));
    tick();
    tickTimer = setInterval(tick, TICK_MS);
    rafId = requestAnimationFrame(frame);
    renderPlayState();
    liteWatch(true);                                                             // LITE-1
    live(t("live.playing"));
    return true;
  }
  function tick() {
    var p = playing, a = actx;
    if (!p || !a) return;
    var pr = recording && (recMeta || midiRec);                 // R3: punch out at the selection's end
    if (pr && pr.keepB != null && position() >= pr.keepB + 0.15) { stopRecording(); return; }
    var horizon = a.currentTime + LOOKAHEAD, last = p.passes[p.passes.length - 1];
    if (p.loop && last.end < horizon) {
      p.passes.push(newPass(p.loop.a, p.loop.b, last.end));
      timeAt(trackNodes, last.end, p.loop.a);
      refStart(last.end, p.loop.a);                                              // E7
      schedAuto(a, trackNodes, p.loop.a, p.loop.b, last.end, false);
    }
    p.passes.forEach(function (ps) {
      if (!ps.fzOn) {                                   // FRZ-1: a frozen track's sound for the whole pass
        ps.fzOn = true;
        Object.keys(trackNodes).forEach(function (id) {
          var n = trackNodes[id];
          if (n.fz && n.fzr) schedFrozen(a, n, n.fz, n.fzr, ps.from, ps.to, ps.start + n.shift, p.sources);
        });
      }
      Object.keys(trackNodes).forEach(function (id) {   // PHONE-2: prepared tracks, a few seconds at a time
        var n = trackNodes[id];
        if (n.lz) schedLite(a, n, ps, horizon, p.sources);
      });
      while (ps.pending.length && ps.start + (Math.max(ps.from, ps.pending[0].at) - ps.from) < horizon) {
        var c = ps.pending.shift(), n = trackNodes[c.t];
        if (n && !n.br) scheduleClip(a, c, ps.from, ps.to, ps.start + n.shift, n.input, p.sources, n.takes);
      }
      while (ps.notes.length && ps.start + (ps.notes[0].at - ps.from) < horizon) {
        var q = ps.notes.shift(), qn = trackNodes[q.t];
        if (qn && !qn.br) scheduleNote(a, q, ps.from, ps.start + qn.shift, qn, p.sources);
      }
      if (prefs.metro) {
        var map = tmap();
        for (var bt = C.secAtBeat(map, ps.beat); bt < ps.to && ps.start + (bt - ps.from) < horizon; bt = C.secAtBeat(map, ++ps.beat)) {
          var when = ps.start + (bt - ps.from);
          if (when >= a.currentTime - 0.01) p.clicks.push(scheduleClick(a, when, C.beatIsBar(map, ps.beat)));
        }
      }
    });
    if (BL && p.bl) BL.pump(a, p.passes);           // D8: the plugins' sound, rendered ahead
    p.passes = p.passes.filter(function (ps) { return ps.end > a.currentTime - 0.5 || ps === p.passes[p.passes.length - 1]; });
    if (p.sources.length > 200) p.sources = p.sources.filter(function (s) { return !(s.end < a.currentTime - 0.2); }).slice(-600);
    if (p.clicks.length > 64) p.clicks = p.clicks.slice(-64);
    if (!p.loop && !recording && a.currentTime > last.end + 0.1) { playhead = last.to; stopAll(); renderPlayhead(); }
    if (recording && recMeta && a.currentTime - recMeta.ctx0 > MAX_REC_SEC) { showToast(t("toast.recMax")); stopRecording(); }
  }
  // Project time now (what is heard, after the output latency).
  function position() {
    var p = playing, a = actx;
    if (!p || !a) return playhead;
    var now = a.currentTime - (a.outputLatency || 0) - fxLat;
    for (var i = p.passes.length - 1; i >= 0; i--) {
      var ps = p.passes[i];
      if (now >= ps.start) return ps.from + Math.min(now - ps.start, ps.to - ps.from);
    }
    return p.passes[0].from;
  }
  function frame() {
    if (!playing) return;
    var pos = position();
    renderPlayhead();
    followPlayhead(pos);
    drawMeter();
    autoTick();
    if (Roll) Roll.tick(pos);
    rafId = requestAnimationFrame(frame);
  }
  var meterBuf = null;
  function drawMeter() {
    var cv = $("meter"), g = cv.getContext && cv.getContext("2d");
    if (!g) return;
    if (analyser && !meterBuf) meterBuf = new Float32Array(analyser.fftSize);
    var pk = 0;
    if (playing && analyser) {
      analyser.getFloatTimeDomainData(meterBuf);
      for (var i = 0; i < meterBuf.length; i++) { var v = Math.abs(meterBuf[i]); if (v > pk) pk = v; }
    }
    var db = pk > 0 ? 20 * Math.log10(pk) : -60, f = clamp((db + 48) / 48, 0, 1);
    g.clearRect(0, 0, cv.width, cv.height);
    var css = getComputedStyle(document.documentElement);
    g.fillStyle = css.getPropertyValue("--border").trim() || "#333";
    g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = pk >= 0.99 ? "#e01b24" : db > -6 ? "#f6d32d" : "#33d17a";
    g.fillRect(0, 0, Math.round(cv.width * f), cv.height);
  }
  function stopNodes() {
    clearInterval(tickTimer); tickTimer = null;
    refStopSrc(0);
    if (BL && playing && playing.bl) BL.stop();
    cancelAnimationFrame(rafId); rafId = 0;
    if (playing) {
      playing.sources.concat(playing.clicks).forEach(function (s) { try { s.stop(); } catch (e) {} try { s.disconnect(); } catch (e) {} });
    }
    if (FX) FX.setTime({ playing: false });          // also drops the MIDI that waits
    Object.keys(trackNodes).forEach(function (k) {
      var n = trackNodes[k];
      if (n.nx) FX.midi(k, [[0, 0xB9, 123, 0]]);     // all notes off
      [n.gain, n.pan, n.tap, n.ag, n.wd].concat(n.sends.map(function (x) { return x.g; })).forEach(function (x) { try { if (x) x.disconnect(); } catch (e) {} });
    });
    trackNodes = {};
    pmJob++;                                         // PHONE-1: a preparation that waits to play does not
    if (liteW) liteWatch(false);
    if (FX) FX.disconnect();
    playing = null;
    ldRun(false);
  }
  function pause() {
    if (!playing) return;
    if (recording) { stopRecording(); return; }
    commitAll();
    playhead = position();
    stopNodes();
    renderPlayState(); renderPlayhead(); drawMeter();
    live(t("live.stopped"));
  }
  function stopAll() {
    if (recording) { stopRecording(); return; }
    commitAll();
    var was = !!playing;
    stopNodes();
    renderPlayState(); drawMeter();
    if (was) live(t("live.stopped"));
  }
  function stopBtn() {
    if (recording) { stopRecording(); return; }
    if (playing) { stopAll(); }
    else playhead = proj && proj.loop.on ? proj.loop.a : 0;
    renderPlayhead();
  }
  function togglePlay() {
    if (recording) { stopRecording(); return; }
    if (playing) { pause(); return; }
    if (!proj) return;
    if (play(playhead, { open: prefs.metro }) !== false) startWrite();
  }
  function seek(sec) {
    playhead = Math.max(0, Math.min(C.MAX_SEC, sec));
    if (playing && !recording) play(playhead, { open: prefs.metro });
    else renderPlayhead();
  }
  function replayIfPlaying() {
    if (playing && !recording) play(position(), { open: prefs.metro });
  }
  function applyOutput() {
    if (!actx || typeof actx.setSinkId !== "function") return;
    try { Promise.resolve(actx.setSinkId(prefs.outDev || "")).catch(function () {}); } catch (e) {}
  }

  // ---------- 8. Recording ----------
  var recMeta = null;            // { stream, node, srcNode, chunks, ch, ctx0, tid, from }
  var recWorklet = null;
  function armTrack(tid) {
    prefs.arm = prefs.arm === tid ? "" : tid; savePrefs();
    renderRows();
    if (Remote) Remote.changed();
    var tr = C.find(data, "tracks", prefs.arm);
    if (tr) live(t("toast.armed", { name: tr.name }));
  }
  // R3: where a take starts, what of it is kept and its count-in
  function recStart() {
    var pw = C.punchWindow(proj.loop, prefs.punch, playhead), from = playhead;
    if (pw.b !== null && (playhead >= pw.b || playhead < pw.a - 30)) from = pw.a;    // punch: from the selection when the playhead is past it or far before
    var ci = C.countIn(tmap(), from, prefs.cin);
    return { from: from, keepA: Math.max(pw.a, from), keepB: pw.b, cin: ci, delay: ci.length ? ci[0].dt : 0, punch: pw.b !== null };
  }
  function recSay(go) {
    if (go.punch) showToast(t("rc.punchAt", { a: C.fmtTime(go.keepA), b: C.fmtTime(go.keepB) }));
    live(go.cin.length ? t("rc.counting") : t("live.recording"));
  }
  function startRecording() {
    if (recording) { stopRecording(); return; }
    var target = proj && (C.find(data, "tracks", prefs.arm) || C.find(data, "tracks", selTrack));
    if (target && target.p === proj.id && isInst(target)) {
      // a plugin instrument live from the keyboard the bridge reads: the take is its notes
      if (ioOn() && prefs.io.fx.id && prefs.io.fx.inst) { prefs.arm = target.id; savePrefs(); startIoRec(target); return; }
      startMidiRec(target); return;
    }
    if (ioOn() && !keysOpen()) {
      if (!ensureProject()) return;
      var it = C.find(data, "tracks", prefs.arm) || C.find(data, "tracks", selTrack);
      if (!it || it.p !== proj.id) { edit(function () { it = addTrack(); }); }
      if (!it) return;
      prefs.arm = it.id; savePrefs();
      startIoRec(it);
      return;
    }
    var a = audio(), fromSynth = keysOpen();
    if (!a || !a.audioWorklet || (!fromSynth && !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia))) { showToast(t("toast.noRec")); return; }
    if (!ensureProject()) return;
    var tr = C.find(data, "tracks", prefs.arm) || C.find(data, "tracks", selTrack);
    if (!tr || tr.p !== proj.id) { edit(function () { tr = addTrack(); }); }
    if (!tr) return;
    prefs.arm = tr.id; savePrefs();
    if (playing) { playhead = position(); stopNodes(); }
    resume();
    var cons = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
    if (prefs.inDev) cons.deviceId = { exact: prefs.inDev };
    var stream = null;
    // the keyboard panel is open: the synth is the input, no microphone is asked for
    (fromSynth ? Promise.resolve(null) : navigator.mediaDevices.getUserMedia({ audio: cons }).catch(function () {
      if (!prefs.inDev) throw new Error("nomic");
      return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    })).then(function (s) {
      stream = s;
      recWorklet = recWorklet || a.audioWorklet.addModule("rec.worklet.js");
      return recWorklet;
    }).then(function () {
      var srcNode = fromSynth ? synthBus(a) : a.createMediaStreamSource(stream);
      var node = new AudioWorkletNode(a, "studio-recorder", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      var mute = a.createGain(); mute.gain.value = 0;
      srcNode.connect(node); node.connect(mute); mute.connect(a.destination);
      // E1: with the loop on (and the playhead before its end) the take goes on round after round
      var lp = proj.loop.on && playhead < proj.loop.b ? { a: proj.loop.a, b: proj.loop.b } : null, go = recStart();
      recMeta = { stream: stream, node: node, srcNode: srcNode, mute: mute, chunks: [], ch: 1, ctx0: 0, tid: tr.id, from: go.from, frames: 0, done: null, synth: fromSynth, loop: lp,
                  keepA: go.keepA, keepB: go.keepB };
      if (fromSynth) live(t("toast.recSynth", { name: tr.name }));
      node.port.onmessage = function (e) {
        var m = e.data || {};
        if (typeof m.start === "number") { recMeta.ctx0 = m.start; recMeta.ch = m.ch; }
        if (m.chunk) { recMeta.chunks.push(m.chunk); recMeta.frames += m.chunk[0].length; }
        if (m.done && recMeta.done) recMeta.done();
      };
      recording = true;
      playhead = go.from;
      play(go.from, { noLoop: !lp, open: true, delay: go.delay, cin: go.cin });
      renderAll();
      recSay(go);
    }).catch(function () {
      if (stream) stream.getTracks().forEach(function (k) { k.stop(); });
      recording = false; recMeta = null; recWorklet = null;
      showToast(fromSynth ? t("toast.noRec") : t("toast.noMic"));
      renderPlayState();
    });
  }
  function stopRecording() {
    if (recording && midiRec) { stopMidiRec(); return; }
    if (recording && ioRec) { stopIoRec(); return; }
    if (!recording || !recMeta) return;
    var r = recMeta, a = actx, t0 = playing ? playing.t0 : 0, from = r.from;
    recording = false;
    stopNodes();
    renderPlayState();
    var finish = function () {
      try { if (r.synth) r.srcNode.disconnect(r.node); else r.srcNode.disconnect(); } catch (e) {}
      try { r.node.disconnect(); r.mute.disconnect(); } catch (e) {}
      if (r.stream) r.stream.getTracks().forEach(function (k) { k.stop(); });
      recMeta = null;
      saveTake(r, a, t0, from);
    };
    r.done = finish;
    r.node.port.postMessage("stop");
    setTimeout(function () { if (recMeta === r) finish(); }, 1500);
  }
  function saveTake(r, a, t0, from) {
    if (!r.frames) { showToast(t("toast.recEmpty")); renderAll(); return; }
    var rate = a.sampleRate, ch = r.ch > 1 ? 2 : 1, chans = [];
    for (var c = 0; c < ch; c++) chans.push(new Float32Array(r.frames));
    var o = 0;
    r.chunks.forEach(function (k) {
      for (var c2 = 0; c2 < ch; c2++) chans[c2].set(k[Math.min(c2, k.length - 1)], o);
      o += k[0].length;
    });
    // Where the first frame belongs on the timeline: the audio clock of
    // the first frame, minus the output delay and the user's offset.
    // (the synth has no input delay: no recording offset for it)
    var lat = (a.outputLatency || 0) + (a.baseLatency || 0) + (r.synth ? 0 : prefs.lat / 1000) + fxLat;
    var at = from + (r.ctx0 - t0) - lat, skip = 0;
    if (at < 0) { skip = Math.min(r.frames - 1, Math.round(-at * rate)); at = 0; }
    if (skip) chans = chans.map(function (d) { return d.subarray(skip); });
    // R3: the count-in and what lies outside the punch window go
    if (r.keepA != null && at < r.keepA) { var s2 = Math.min(chans[0].length, Math.round((r.keepA - at) * rate)); chans = chans.map(function (d) { return d.subarray(s2); }); at = r.keepA; }
    if (r.keepB != null) { var n2 = Math.max(0, Math.round((r.keepB - at) * rate)); if (n2 < chans[0].length) chans = chans.map(function (d) { return d.subarray(0, n2); }); }
    if (chans[0].length < Math.round(C.MIN_LEN * rate)) { showToast(t("toast.recEmpty")); renderAll(); return; }
    var buf = a.createBuffer(ch, chans[0].length, rate);
    chans.forEach(function (d, k) { buf.copyToChannel(d, k); });
    var tr = C.find(data, "tracks", r.tid);
    if (!tr || !proj || tr.p !== proj.id) { showToast(t("toast.recFail")); return; }
    if (allClips().length >= C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); return; }
    busy(t("busy.saveTake"));
    var name = (tr.name || "take") + " " + new Date().toTimeString().slice(0, 5).replace(":", ".");
    var before = snapshot();
    takeBlob(chans, rate).then(function (tk) { return addSource(name, tk.ext, tk.blob, buf); }).then(function (src) {
      var n = landTake(tr, C.normClip({ id: newCid(), m: 0, p: proj.id, t: tr.id, s: src.id, at: at, off: 0, len: buf.duration }), r.loop);
      undoStack.push(before); redoStack = [];
      playhead = r.keepA != null ? Math.min(from, r.keepA) : from;
      busy(null);
      changed();
      showToast(n > 1 ? t("tl.rounds", { n: n, name: tr.name }) : t("toast.recSaved", { name: tr.name }));
    }, function (e) {
      busy(null);
      showToast(e && e.message === "nodisk" ? t("toast.noDisk") : t("toast.recFail"));
      renderAll();
    });
  }

  // ---------- 8b'. Takes and comping (STUDIO-DAW E1) ----------
  // A take on a track with no take lanes and nothing under it simply goes
  // on the track, as before. Otherwise each take (each round of a loop
  // recording) gets a lane of its own under the track, what the track had
  // there gets one too (only the first time, when it has no lanes yet),
  // and the last whole round is comped in. Part of the caller's undo
  // step. Returns how many takes were kept (0: none made).
  function newCid() { return C.newId("c", Math.random); }
  function landTake(tr, clip, loop) {
    if (!clip) return 0;
    var rounds = loop ? C.loopRounds(clip, loop.a, loop.b) : [clip];
    var main = clipsOf(tr.id), lanes = C.takesOfTrack(data, tr.id);
    var a = Infinity, b = 0;
    rounds.forEach(function (c) { a = Math.min(a, c.at); b = Math.max(b, C.clipEnd(c)); });
    var under = main.filter(function (c) { return c.at < b - 1e-6 && C.clipEnd(c) > a + 1e-6; });
    var keepOld = !lanes.length && under.length > 0;
    var room = C.MAX_CLIPS - allClips().length;
    if ((rounds.length === 1 && !lanes.length && !under.length) || room < rounds.length + under.length + 4) { put("clips", clip); return 0; }
    var nums = C.laneNums(lanes), need = rounds.length + (keepOld ? 1 : 0);
    if (nums.length && nums[nums.length - 1] + need > C.MAX_TAKES) {          // close the gaps first
      nums.forEach(function (n, i) { lanes.forEach(function (c) { if (c.ln === n && n !== i + 1) put("clips", Object.assign({}, c, { ln: i + 1 })); }); });
      nums = nums.map(function (n, i) { return i + 1; });
    }
    var next = (nums.length ? nums[nums.length - 1] : 0) + 1;
    if (keepOld && next <= C.MAX_TAKES) {
      under.forEach(function (c) {
        var x = c;
        if (x.at < a) x = C.trimStart(x, a, 0);
        if (C.clipEnd(x) > b) x = C.trimEnd(x, b, 0);
        x = Object.assign({}, x, { id: newCid(), ln: next });
        delete x.grp;
        put("clips", C.normClip(x));
      });
      next++;
    }
    var pick = C.compRound(rounds, loop ? loop.a : 0, loop ? loop.b : 0);
    var skip = Math.max(0, rounds.length - (C.MAX_TAKES - next + 1)), kept = 0;   // no room: the first rounds go
    rounds.forEach(function (c, i) {
      if (i < skip && i !== pick) return;
      put("clips", C.normClip(Object.assign({}, c, { id: newCid(), ln: Math.min(C.MAX_TAKES, next++) })));
      kept++;
    });
    var ops = C.compTake(main, Object.assign({}, rounds[pick], { ln: 1 }), rounds[pick].at, C.clipEnd(rounds[pick]), newCid);
    if (ops) {
      ops.del.forEach(function (id) { remove("clips", id); });
      ops.put.forEach(function (c) { var n = C.normClip(c); if (n) put("clips", n); });
    }
    prefs.takes[tr.id] = true; savePrefs();
    if (skip) showToast(t("tl.full", { n: C.MAX_TAKES }));
    return kept;
  }
  function toggleTakes(tid) {
    if (prefs.takes[tid]) delete prefs.takes[tid]; else prefs.takes[tid] = true;
    savePrefs();
    renderRows();
  }
  // The rows of a track's take lanes: a head (its number, Use all, delete) and the lane.
  function takeRows(tr) {
    var list = C.takesOfTrack(data, tr.id), nums = C.laneNums(list);
    return nums.map(function (n, i) {
      var row = el("div", "row takes"), head = el("div", "head tk-head");
      row.setAttribute("data-t", tr.id);
      row.style.setProperty("--tc", tr.rgb || tr.color);
      var name = el("button", "tk-name", t("tl.n", { n: i + 1 }));
      name.type = "button";
      setLabel(name, t("tl.useAll", { n: i + 1 }) + ": " + tr.name);
      name.addEventListener("click", function () { compLane(tr.id, n, 0, C.MAX_SEC); });
      head.appendChild(name);
      var del = iconBtn("trash", t("tl.del", { n: i + 1 }) + ": " + tr.name, function () { delLane(tr.id, n); });
      del.classList.add("tk-del");
      head.appendChild(del);
      row.appendChild(head);
      var area = el("div", "tk-lane");
      area.setAttribute("data-t", tr.id);
      area.setAttribute("data-n", String(n));
      area.setAttribute("role", "group");
      setLabel(area, t("tl.lane", { n: i + 1, name: tr.name }));
      row.appendChild(area);
      return row;
    });
  }
  // whether the comp clip c plays the same stretch of the same file as the take tk
  function sameTake(c, tk) {
    return c.s === tk.s && C.clipRate(c) === C.clipRate(tk) && (c.st || 0) === (tk.st || 0) && (c.rv || 0) === (tk.rv || 0) &&
      Math.abs((c.at - c.off / C.clipRate(c)) - (tk.at - tk.off / C.clipRate(tk))) < 1e-3;
  }
  function drawTakeLane(area) {
    var tid = area.getAttribute("data-t"), n = +area.getAttribute("data-n"), z = zoom();
    var main = clipsOf(tid);
    area.innerHTML = "";
    C.takesOfTrack(data, tid).filter(function (c) { return c.ln === n; }).forEach(function (c) {
      var d = clipEl(c);
      d.className = d.className.replace(/\bclip\b/, "clip tk") + " tclip";
      d.removeAttribute("data-c");
      d.setAttribute("data-k", c.id);
      d.setAttribute("aria-label", t("tl.clip", { a: C.fmtTime(c.at), b: C.fmtTime(C.clipEnd(c)) }));
      [].forEach.call(d.querySelectorAll(".c-fh, .c-edge"), function (x) { x.remove(); });
      // the stretches of this take that play now
      main.forEach(function (m) {
        if (C.isMidi(m) || !sameTake(m, c)) return;
        var a = Math.max(m.at, c.at), b = Math.min(C.clipEnd(m), C.clipEnd(c));
        if (b - a < 1e-3) return;
        var on = el("span", "tk-on");
        on.style.left = ((a - c.at) * z) + "px"; on.style.width = Math.max(2, (b - a) * z) + "px";
        d.appendChild(on);
        d.classList.add("used");
      });
      d.addEventListener("keydown", function (e) {
        if (e.key !== "Enter" && e.key !== " ") return;
        e.preventDefault(); e.stopPropagation();
        compLane(tid, n, c.at, C.clipEnd(c));
      });
      area.appendChild(d);
    });
  }
  // Comp a..b of lane n into the track (every take clip of the lane there): one undo step.
  function compLane(tid, n, a, b) {
    var tr = C.find(data, "tracks", tid);
    if (!tr || !proj) return;
    var list = C.takesOfTrack(data, tid).filter(function (c) { return c.ln === n && c.at < b && C.clipEnd(c) > a; });
    if (!list.length) return;
    if (allClips().length + list.length * 2 > C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); return; }
    var done = 0;
    edit(function () {
      list.forEach(function (tk) {
        var ops = C.compTake(clipsOf(tid), tk, a, b, newCid);
        if (!ops) return;
        ops.del.forEach(function (id) { remove("clips", id); });
        ops.put.forEach(function (c) { var x = C.normClip(c); if (x) put("clips", x); });
        done++;
      });
    });
    var nums = C.laneNums(C.takesOfTrack(data, tid));
    if (done) live(t("tl.comped", { n: nums.indexOf(n) + 1, a: C.fmtTime(Math.max(a, list[0].at)), b: C.fmtTime(Math.min(b, C.clipEnd(list[list.length - 1]))) }));
  }
  function delLane(tid, n) {
    var list = C.takesOfTrack(data, tid).filter(function (c) { return c.ln === n; });
    if (!list.length) return;
    edit(function () { list.forEach(function (c) { remove("clips", c.id); }); });
    if (!C.takesOfTrack(data, tid).length) { delete prefs.takes[tid]; savePrefs(); renderRows(); }
    undoToast(t("tl.deleted"), undo);
  }
  // A drag on a take lane comps the stretch swept (snapped to the grid); a
  // click on a take clip comps all of it.
  function takeDown(e, area) {
    if (!proj) return;
    e.preventDefault();
    var tid = area.getAttribute("data-t"), n = +area.getAttribute("data-n"), x0 = e.clientX, s0 = secAt(e.clientX), band = null;
    var hit = e.target.closest && e.target.closest(".tclip");
    try { area.setPointerCapture(e.pointerId); } catch (err) {}
    var range = function (cx) {
      var s1 = secAt(cx), lo = Math.min(s0, s1), hi = Math.max(s0, s1);
      if (prefs.snap !== "off") { lo = snapP(lo, prefs.snap); hi = snapP(hi, prefs.snap); }
      return [lo, hi];
    };
    var move = function (ev) {
      if (Math.abs(ev.clientX - x0) < 4 && !band) return;
      var r = range(ev.clientX);
      if (!band) { band = el("span", "tk-band"); area.appendChild(band); }
      band.style.left = (r[0] * zoom()) + "px"; band.style.width = Math.max(1, (r[1] - r[0]) * zoom()) + "px";
    };
    var up = function (ev) {
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerup", up);
      area.removeEventListener("pointercancel", up);
      if (ev.type === "pointercancel") { if (band) band.remove(); return; }
      if (band) {
        var r = range(ev.clientX);
        band.remove();
        if (r[1] - r[0] >= C.MIN_LEN) compLane(tid, n, r[0], r[1]);
        return;
      }
      if (hit) { var c = C.find(data, "clips", hit.getAttribute("data-k")); if (c) compLane(tid, n, c.at, C.clipEnd(c)); }
    };
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerup", up);
    area.addEventListener("pointercancel", up);
  }

  // ---------- 8c. Recording through the sound card (orOS Bridge) ----------
  // With Settings › "Record and play through" on orOS Bridge, the bridge
  // opens the card itself (WASAPI, JACK, PipeWire/PulseAudio, ALSA). The
  // song from the playhead is rendered first (renderMix, plus the click)
  // at the card's own rate and sent ahead; the bridge plays it and records
  // the chosen inputs in the same callback, so the take shares the card's
  // clock with what was heard. A take lands at the playhead minus the
  // bridge's round-trip estimate and the recording offset. "Every input"
  // gives one new mono track per input; all takes are one undo step.
  var IO_CLICK_TAIL = 120;       // seconds of click after the song's end
  var ioRec = null;              // { from, sr, lat, tracks: [{tr, chans}], record, pos, timer }
  var ioDevs = [], ioTest = false;
  // the plugin live on the inputs: its effects list, the open one {h, id, latency, monitor},
  // its last state (base64, this session) and the closing of the card in progress
  var ioFxList = [], ioLive = null, ioFxSt = { id: "", b64: "" }, ioClosing = null, ioFxWarned = false, ioMidiList = [];
  function ioOn() { return prefs.io.on === true; }
  function ioBackend() { return ioDevs.filter(function (b) { return b.id === prefs.io.be; })[0] || null; }
  function ioInDev() {
    var b = ioBackend();
    if (!b) return null;
    return b.inputs.filter(function (d) { return d.name === prefs.io.inp; })[0] || b.inputs.filter(function (d) { return d.def; })[0] || b.inputs[0] || null;
  }
  // the input channels a take records (from 0): one, a pair, or every input
  function ioChannels(n) {
    var ch = prefs.io.ch, out = [], i;
    if (ch === "all") { for (i = 0; i < Math.min(n, 32); i++) out.push(i); return out; }
    var m = /^(\d+)(\+(\d+))?$/.exec(ch) || ["", "1"];
    var a = Math.min(parseInt(m[1], 10), n) - 1;
    out.push(Math.max(0, a));
    if (m[3] && a + 1 < n) out.push(a + 1);
    return out;
  }
  // ASIO has one driver for input and output: the card picked for recording also plays
  function ioOutName() { return prefs.io.be === "asio" ? prefs.io.inp : prefs.io.out; }
  function ioStatus(text) { $("io-status").textContent = text || ""; }
  function ioShow(which) {
    $("io-pair").hidden = which !== "pair";
    $("io-on").hidden = which !== "on";
    $("io-off").hidden = which !== "off";
  }
  function renderIo() {
    var on = ioOn();
    $("io-mode").value = on ? "br" : "";
    $("io-sec").hidden = !on;
    ["in-dev", "dev-refresh"].forEach(function (id) { $(id).hidden = on; });
    var lbl = document.querySelector('label[for="in-dev"]');
    if (lbl) lbl.hidden = on;
    if (!on) { ioTestOff(); return; }
    ioStatus(t("br.connecting"));
    ioShow("");
    brLib().then(function () { return BRG.connect(); }).then(function (r) {
      if (r === "pair") {
        ioShow("pair"); ioStatus("");
        $("io-code").value = "";
        return BRG.pair();
      }
      return ioLoad();
    }).then(null, function () { ioShow("off"); ioStatus(t("io.noBridge")); });
  }
  function ioSendCode() {
    var code = $("io-code").value.replace(/\D/g, "");
    if (code.length !== 6) { ioStatus(t("br.badCode")); return; }
    BRG.sendCode(code).then(ioLoad, function () { ioStatus(t("br.badCode")); return BRG.pair().then(null, function () {}); });
  }
  function ioLoad() {
    ioStatus(t("io.looking"));
    return BRG.devices().then(function (list) {
      ioDevs = list;
      if (!ioBackend()) {
        var first = list.filter(function (b) { return b.ok && b.inputs.length; })[0];
        if (first) { prefs.io.be = first.id; savePrefs(); }
      }
      ioShow("on");
      ioFill();
      // the plugins the bridge knows and the keyboards it reads, for "Listen through a plugin"
      return BRG.list().then(function (pl) {
        ioFxList = pl;
        return BRG.midiDevices().then(function (m) { ioMidiList = m; }, function () { ioMidiList = []; });
      }).then(ioFxFill, function () {});
    }, function () { ioShow("off"); ioStatus(t("io.old")); });
  }
  function ioFxFill() {
    var sel = $("io-fx"), fx = prefs.io.fx, ms = $("io-midi");
    sel.innerHTML = "";
    opt(sel, "", t("io.fxNone"));
    [["br.effects", false], ["br.instruments", true]].forEach(function (g) {
      var items = ioFxList.filter(function (x) { return x.instrument === g[1]; });
      if (!items.length) return;
      var og = document.createElement("optgroup");
      og.label = t(g[0]);
      items.forEach(function (x) { opt(og, x.id, x.name + (x.vendor ? " · " + x.vendor : "") + " (" + (x.format === "clap" ? "CLAP" : "VST3") + ")"); });
      sel.appendChild(og);
    });
    sel.value = fx.id;
    if (sel.value !== fx.id) sel.value = "";
    $("io-fx-sec").hidden = !ioFxList.length;
    $("io-fx-on").hidden = !sel.value;
    // an instrument plays from a keyboard the bridge reads; its take keeps the notes
    $("io-fx-hint").textContent = t(fx.inst ? "io.fxInstHint" : "io.fxHint");
    $("io-midi-sec").hidden = !fx.inst;
    $("io-fx-wet-sec").hidden = fx.inst;
    ms.innerHTML = "";
    if (!ioMidiList.length) opt(ms, "", t("io.noKeys"));
    ioMidiList.forEach(function (n) { opt(ms, n, n); });
    if (ioMidiList.indexOf(fx.midi) < 0 && ioMidiList.length) { fx.midi = ioMidiList[0]; savePrefs(); }   // the first keyboard until one is chosen
    ms.value = fx.midi;
    $("io-fx-gain").value = String(fx.gain);
    $("io-fx-gout").textContent = fx.gain + "%";
    $("io-fx-wet").value = fx.wet ? "1" : "";
  }
  function ioFxPick() {
    var id = $("io-fx").value, x = ioFxList.filter(function (p) { return p.id === id; })[0];
    prefs.io.fx = Object.assign({}, prefs.io.fx, { id: x ? x.id : "", name: x ? C.clipLine(x.name, 80) : "", inst: !!(x && x.instrument) });
    savePrefs();
    ioTestOff();
    ioFxFill();
  }
  // The plugin goes live on the open card: the chosen inputs (one or a pair)
  // go through it and it is heard at once. Its sound is the one the track
  // keeps (or this session's last), so a freeze later sounds the same.
  // A plugin that cannot go live leaves the take as it was (a toast says so).
  function ioLiveOpen(inputs, wet, tr) {
    var fx = prefs.io.fx;
    ioLive = null;
    ioFxWarned = false;
    if (!fx.id || (!fx.inst && !inputs.length)) return Promise.resolve(null);
    if (fx.inst && !fx.midi) { showToast(t("io.fxNoKeys", { name: fx.name })); return Promise.resolve(null); }
    return ioTrackState(tr, fx.id).then(function (st) {
      if (!st && ioFxSt.id === fx.id) st = ioFxSt.b64;
      var o = { plugin: fx.id, inputs: fx.inst ? [] : inputs.slice(0, 2), out: 0, gain: fx.gain / 100, on: true, record: wet && !fx.inst ? "wet" : "dry" };
      if (fx.inst) o.midi = fx.midi;
      if (st) o.state = st;
      return BRG.liveOpen(o);
    }).then(function (j) {
      ioLive = { h: j.h, id: fx.id, name: fx.name, latency: Math.max(0, j.latency | 0), monitor: j.monitor | 0, inst: fx.inst };
      return ioLive;
    }, function (e) {
      showToast(e && /unknown op/.test(e.message || "") ? t("io.fxOld") : t("io.fxFail", { name: fx.name }));
      return null;
    });
  }
  // the state a track keeps for this plugin (a take through it, or a freeze)
  function ioTrackState(tr, id) {
    var fs = fsApi(), path = tr && tr.br && tr.br.id === id ? tr.br.st : tr && tr.lv && tr.lv.id === id ? tr.lv.st : "";
    if (!path || !fs) return Promise.resolve("");
    return Promise.resolve(fs.readBlob(path)).then(function (b) { return b.text(); }).then(function (x) { return x.trim(); }, function () { return ""; });
  }
  // keep the live plugin's sound (the person may have changed it in its window), then let it go
  function ioLiveDone() {
    var lv = ioLive;
    ioLive = null;
    if (!lv || !BRG) return Promise.resolve(null);
    return BRG.state(lv.h).then(function (b64) { ioFxSt = { id: lv.id, b64: b64 }; return { id: lv.id, name: lv.name, b64: b64 }; },
      function () { return null; });
  }
  function ioFxWindow() {
    if (!ioLive) { ioStatus(t("io.fxWinFirst")); return; }
    BRG.editor(ioLive.h).then(null, function () { ioStatus(t("br.fail")); });
  }
  function opt(sel, value, text, disabled) {
    var o = el("option", "", text);
    o.value = value;
    if (disabled) o.disabled = true;
    sel.appendChild(o);
  }
  function ioFill() {
    var be = $("io-be"), b;
    be.innerHTML = "";
    ioDevs.forEach(function (x) { opt(be, x.id, x.ok ? x.label : t("io.notRunning", { name: x.label }), !x.ok); });
    be.value = prefs.io.be;
    b = ioBackend();
    [["io-in", "inputs", "inp"], ["io-out", "outputs", "out"]].forEach(function (k) {
      var sel = $(k[0]);
      sel.innerHTML = "";
      opt(sel, "", t("dev.default"));
      (b ? b[k[1]] : []).forEach(function (d) { opt(sel, d.name, d.name + (d.channels > 2 ? " · " + t("io.nIn", { n: d.channels }) : "")); });
      sel.value = prefs.io[k[2]];
      if (sel.value !== prefs.io[k[2]]) sel.value = "";
    });
    var dev = ioInDev(), n = dev ? dev.channels : 2, ch = $("io-ch"), i;
    ch.innerHTML = "";
    for (i = 1; i <= Math.min(n, 32); i++) opt(ch, String(i), t("io.one", { n: i }));
    for (i = 1; i + 1 <= Math.min(n, 32); i += 2) opt(ch, i + "+" + (i + 1), t("io.pair", { a: i, b: i + 1 }));
    if (n > 1) opt(ch, "all", t("io.all", { n: Math.min(n, 32) }));
    ch.value = prefs.io.ch;
    if (ch.value !== prefs.io.ch) { ch.value = "1"; }
    $("io-ex-sec").hidden = !(b && b.exclusive);
    $("io-out-sec").hidden = prefs.io.be === "asio";
    // Steinberg's guidelines: the ASIO Compatible Logo in every dialog that offers ASIO
    $("io-asio").hidden = !ioDevs.some(function (x) { return x.id === "asio"; });
    $("io-ex").value = prefs.io.ex ? "1" : "";
    $("io-test").disabled = !b || !b.ok;
    ioStatus(b && b.ok ? t("io.ready", { name: b.label }) : t("io.none"));
  }
  function ioPick(key, value) {
    prefs.io[key] = value;
    if (key === "be") { prefs.io.inp = ""; prefs.io.out = ""; }
    savePrefs();
    ioTestOff();
    ioFill();
  }
  // "Check the inputs": the card opens (nothing played) and the meters move
  function ioTestToggle() {
    if (ioTest) { ioTestOff(); return; }
    var b = ioBackend();
    if (!b || recording) return;
    ioTest = true;
    $("io-test").setAttribute("aria-pressed", "true");
    $("io-test").classList.add("on");
    var j;
    Promise.resolve(ioClosing).then(function () {
      return BRG.audioOpen({ backend: b.id, input: prefs.io.inp, output: ioOutName(), exclusive: prefs.io.ex, record: [] });
    }).then(function (x) {
      j = x;
      if (!ioTest) { BRG.audioClose(); return null; }
      var dev = ioInDev();
      return ioLiveOpen(ioChannels(dev ? dev.channels : 2), false, C.find(data, "tracks", prefs.arm) || C.find(data, "tracks", selTrack));
    }).then(function (lv) {
      if (!ioTest || !j) return;
      ioMeters(j.inputs | 0);
      ioStatus(lv ? t(lv.inst ? "io.fxInstTesting" : "io.fxTesting", { sr: j.sr, ms: Math.round(lv.monitor / j.sr * 1000), name: lv.name })
        : t("io.testing", { sr: j.sr, ms: Math.round((j.latency | 0) / j.sr * 1000) }));
    }, function (e) { ioTestOff(); ioStatus(t("io.openFail", { why: (e && e.message) || "" })); });
  }
  function ioTestOff() {
    if (ioTest && BRG && !ioRec) ioClosing = ioLiveDone().then(function () { return BRG.audioClose(); }).then(function () { ioClosing = null; });
    ioTest = false;
    var b = $("io-test");
    if (b) { b.setAttribute("aria-pressed", "false"); b.classList.remove("on"); }
    if (!ioRec) $("io-meters").innerHTML = "";
  }
  function ioMeters(n) {
    var box = $("io-meters");
    box.innerHTML = "";
    for (var i = 0; i < Math.min(n, 32); i++) {
      var m = el("div", "io-meter");
      m.appendChild(el("span", "", t("io.one", { n: i + 1 })));
      var bar = el("div", "io-bar");
      bar.appendChild(document.createElement("i"));
      m.appendChild(bar);
      box.appendChild(m);
    }
  }
  function ioLevels(ev) {
    if (ioRec && typeof ev.pos === "number") ioRec.pos = ev.pos;
    var lv = ev.live;
    if (lv && ioLive && lv.h === ioLive.h && (lv.slow || lv.failed) && !ioFxWarned) {
      ioFxWarned = true;
      showToast(lv.slow ? t("io.fxSlow", { name: ioLive.name }) : t("io.fxFailed", { name: ioLive.name }));
    }
    var ms = $("io-meters").children;
    (ev.peaks || []).forEach(function (p, i) {
      if (!ms[i]) return;
      var db = p > 0 ? 20 * Math.log10(p) : -90, w = Math.max(0, Math.min(100, (db + 60) / 60 * 100));
      ms[i].lastChild.firstChild.style.width = w + "%";
      ms[i].classList.toggle("hot", p >= 0.99);
    });
  }
  // the click as samples, added into [L, R] (the song starts at `from`)
  function ioClick(chans, from, sr) {
    var map = tmap(), len = chans[0].length, v = Math.pow(prefs.mvol / 100, 1.5) * 0.6;
    var n = Math.round(0.06 * sr), att = Math.max(1, Math.round(0.002 * sr)), k = Math.ceil(C.beatAtSec(map, from) - 1e-9);
    for (; C.secAtBeat(map, k) < from + len / sr; k++) {
      var f0 = Math.round((C.secAtBeat(map, k) - from) * sr), hz = C.beatIsBar(map, k) ? 1600 : 1000;
      for (var i = 0; i < n && f0 + i < len; i++) {
        var env = i < att ? v * i / att : v * Math.pow(0.0001 / v, Math.min(1, (i - att) / (0.048 * sr)));
        var s = env * Math.sin(2 * Math.PI * hz * i / sr);
        chans[0][f0 + i] += s; chans[1][f0 + i] += s;
      }
    }
  }
  function ioFail(msg) {
    var r = ioRec;
    ioRec = null;
    ioLive = null;
    recording = false;
    if (r && r.timer) clearInterval(r.timer);
    if (BRG) BRG.audioClose();
    busy(null);
    renderAll();
    showToast(msg);
  }
  function startIoRec(tr) {
    var b = ioBackend() || { id: prefs.io.be }, a = audio(), from = playhead, end = songLen();
    if (!a) { showToast(t("toast.noAudio")); return; }
    if (playing) { from = playhead = position(); stopNodes(); }
    ioTestOff();
    recording = true;                            // nothing can be edited while the take is prepared
    ioRec = { from: from, sr: 0, lat: 0, tid: tr.id, record: [], pos: 0, timer: 0, ready: false };
    renderPlayState();
    busy(t("io.prep"));
    if (projClips().some(function (c) { return !C.isMidi(c) && !buffers[c.s]; })) showToast(t("toast.missing"));
    var j;
    Promise.resolve(ioClosing).then(brLib).then(function () { return BRG.connect(); }).then(function (r) {
      if (r === "pair") throw new Error("pair");
      return BRG.devices();
    }).then(function (list) {
      ioDevs = list;
      var bk = ioBackend(), dev = ioInDev();
      if (!bk || !bk.ok) throw new Error("nocard");
      ioRec.inst = isInst(tr);
      ioRec.record = ioRec.inst ? [] : ioChannels(dev ? dev.channels : 2);
      return BRG.audioOpen({ backend: bk.id, input: prefs.io.inp, output: ioOutName(), exclusive: prefs.io.ex, record: ioRec.record });
    }).then(function (x) {
      var wet = prefs.io.fx.wet;
      return ioLiveOpen(ioRec.record, wet, tr).then(function (lv) {
        if (lv && ioRec) ioRec.live = { id: lv.id, name: lv.name, latency: lv.latency, wet: wet && !lv.inst, inputs: ioRec.record.slice(0, 2), inst: lv.inst };
        if (ioRec && ioRec.inst && !(lv && lv.inst)) throw new Error("nolive");   // nothing else would record
        // a note comes in about half the round trip after the sound it was played to
        if (ioRec) ioRec.midiLat = (x.latency | 0) / 2 / x.sr;
        return x;
      });
    }).then(function (x) {
      j = x;
      ioRec.sr = j.sr;
      ioRec.lat = (j.latency | 0) / j.sr + prefs.lat / 1000;
      // a take is at most MAX_REC_SEC: only that much of the song is mixed (a project can be three hours)
      var songSec = Math.min(MAX_REC_SEC, Math.max(0, end - from)), sec = Math.min(MAX_REC_SEC, songSec + (prefs.metro ? IO_CLICK_TAIL : 0));
      if (sec <= 0) return [];
      var len = Math.ceil(sec * j.sr);
      var mix = songSec > 0.01 ? renderMix({ a: from, b: from + songSec }, j.sr) : Promise.resolve([new Float32Array(0), new Float32Array(0)]);
      return mix.then(function (m) {
        if (m[0].length === len && !prefs.metro) return m;
        var out = [new Float32Array(len), new Float32Array(len)];
        out[0].set(m[0].subarray(0, len)); out[1].set(m[1].subarray(0, len));
        if (prefs.metro) ioClick(out, from, j.sr);
        return out;
      });
    }).then(function (chans) {
      if (!ioRec) throw new Error("gone");
      return BRG.play(chans, 0);
    }).then(function () { return BRG.start(); }).then(function () {
      if (!ioRec) return;
      busy(null);
      ioRec.ready = true;
      ioRec.timer = setInterval(function () {
        if (!ioRec) return;
        playhead = ioRec.from + ioRec.pos / ioRec.sr;
        renderPlayhead();
        if (ioRec.pos / ioRec.sr > MAX_REC_SEC) { showToast(t("toast.recMax")); stopRecording(); }
      }, 50);
      renderAll();
      live(t("live.recording"));
    }).then(null, function (e) {
      var m = e && e.message;
      ioFail(m === "pair" ? t("io.pairFirst") : m === "nocard" ? t("io.none") : m === "nobridge" || m === "closed" ? t("io.noBridge")
        : m === "nolive" ? t("io.fxFail", { name: prefs.io.fx.name }) : t("io.openFail", { why: m || "" }));
    });
  }
  function stopIoRec() {
    var r = ioRec;
    if (!r || !r.ready) return;               // still preparing: it starts, then can be stopped
    r.ready = false;
    clearInterval(r.timer);
    busy(t("busy.saveTake"));
    var lost = 0;
    BRG.stop().then(function (s) {
      lost = s.lost | 0;
      r.frames = s.frames | 0;
      if (!r.live || !r.live.inst) return BRG.take(s.frames | 0, r.record.length);
      return BRG.midiTake().then(function (ev) { r.midi = ev; return []; });
    }).then(function (chans) {
      return ioLiveDone().then(function (st) { if (r.live && st) r.live.b64 = st.b64; return chans; });
    }).then(function (chans) {
      BRG.audioClose();
      ioRec = null;
      recording = false;
      playhead = r.from;
      renderPlayState();
      if (lost) showToast(t("io.lost", { n: (lost / r.sr).toFixed(2) }));
      return ioKeep(r, chans);
    }).then(null, function () { ioFail(t("toast.recFail")); });
  }
  // the take onto its track(s): a pair as one stereo clip, every input as one track each
  function ioKeep(r, chans) {
    if (r.live && r.live.inst) return ioKeepNotes(r);
    var a = audio(), tr = C.find(data, "tracks", r.tid);
    busy(null);
    if (!chans.length || !chans[0].length) { showToast(t("toast.recEmpty")); renderAll(); return; }
    if (!tr || !proj || tr.p !== proj.id || !a) { showToast(t("toast.recFail")); renderAll(); return; }
    var at = r.from - r.lat, skip = 0;
    if (at < 0) { skip = Math.min(chans[0].length - 1, Math.round(-at * r.sr)); at = 0; }
    if (skip) chans = chans.map(function (d) { return d.subarray(skip); });
    // a take with the plugin's sound: its channels come back late by the plugin's latency
    if (r.live && r.live.wet && r.live.latency)
      chans = chans.map(function (d, k) {
        if (r.live.inputs.indexOf(r.record[k]) < 0) return d;
        var x = new Float32Array(d.length);
        x.set(d.subarray(Math.min(d.length, r.live.latency)));
        return x;
      });
    var groups = prefs.io.ch === "all" && chans.length > 1 ? chans.map(function (c) { return [c]; }) : [chans];
    if (allClips().length + groups.length > C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); renderAll(); return; }
    var before = snapshot(), stamp = new Date().toTimeString().slice(0, 5).replace(":", "."), saved = 0;
    busy(t("busy.saveTake"));
    var step = function (i) {
      if (i >= groups.length) return Promise.resolve();
      var g = groups[i], dest = i === 0 ? tr : addTrack(C.clipLine(tr.name + " · " + t("io.one", { n: r.record[i] + 1 }), C.MAX_NAME));
      if (!dest) return Promise.resolve();          // no room for more tracks
      var buf = a.createBuffer(g.length, g[0].length, r.sr);
      g.forEach(function (d, k) { buf.copyToChannel(d, k); });
      var name = (dest.name || "take") + " " + stamp;
      return takeBlob(g, r.sr).then(function (tk) { return addSource(name, tk.ext, tk.blob, buf); }).then(function (src) {
        landTake(dest, C.normClip({ id: newCid(), m: 0, p: proj.id, t: dest.id, s: src.id, at: at, off: 0, len: buf.duration }), null);
        saved++;
        // recorded dry through a live plugin: the track keeps that plugin and its sound, ready to freeze
        if (i === 0 && r.live && !r.live.wet && !dest.br) return ioKeepLive(dest, r.live).then(function () { return step(i + 1); });
        return step(i + 1);
      });
    };
    return step(0).then(function () {
      busy(null);
      if (saved) { undoStack.push(before); redoStack = []; }
      changed();
      showToast(t("toast.recSaved", { name: tr.name }));
    }, function (e) {
      busy(null);
      if (saved) { undoStack.push(before); redoStack = []; changed(); }
      showToast(e && e.message === "nodisk" ? t("toast.noDisk") : t("toast.recFail"));
      renderAll();
    });
  }

  // The notes a live instrument got, as Studio notes [note, start s, length s, velocity]:
  // sustain (CC 64) holds released notes, notes still held end with the take
  function ioNotes(ev, sr, lat, endSec) {
    var open = {}, held = {}, sus = false, out = [];
    function end(n, t) {
      var o = open[n];
      delete open[n]; delete held[n];
      if (!o || out.length >= C.MAX_NOTES) return;
      out.push([n, o[0], Math.max(C.MIN_NOTE, t - o[0]), o[1]]);
    }
    ev.forEach(function (e) {
      var at = Math.max(0, e[0] / sr - lat), k = e[1] & 0xf0, n = e[2] & 127, v = e[3] & 127;
      if (k === 0x90 && v > 0) { if (open[n]) end(n, at); delete held[n]; open[n] = [at, v]; }
      else if (k === 0x80 || k === 0x90) { if (!open[n]) return; if (sus) held[n] = 1; else end(n, at); }
      else if (k === 0xb0 && n === 64) { sus = v >= 64; if (!sus) Object.keys(held).forEach(function (x) { end(+x, at); }); }
    });
    Object.keys(open).forEach(function (n) { end(+n, Math.max(endSec, open[n][0] + C.MIN_NOTE)); });
    return out.sort(function (a, b) { return a[1] - b[1] || a[0] - b[0]; });
  }
  // a live instrument's take: its notes as a MIDI clip on the instrument track, which keeps the plugin
  function ioKeepNotes(r) {
    var tr = C.find(data, "tracks", r.tid), endSec = (r.frames || 0) / r.sr;
    busy(null);
    var notes = ioNotes(r.midi || [], r.sr, r.midiLat || 0, endSec);
    if (!notes.length) { showToast(t("toast.recEmpty")); renderAll(); return; }
    if (!tr || !proj || tr.p !== proj.id) { showToast(t("toast.recFail")); renderAll(); return; }
    if (allClips().length >= C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); renderAll(); return; }
    var before = snapshot(), len = Math.max(endSec, N.notesEnd(notes), C.MIN_LEN);
    put("clips", C.normClip({ id: C.newId("c", Math.random), m: 0, p: proj.id, t: tr.id, at: r.from, off: 0, len: len, n: notes }));
    return (tr.br ? Promise.resolve() : ioKeepLive(tr, r.live)).then(function () {
      undoStack.push(before); redoStack = [];
      changed();
      showToast(t("mi.recSaved", { n: notes.length, name: tr.name }));
    });
  }
  function ioKeepLive(dest, lv) {
    var fs = fsApi(), path = BR_DIR + "/" + dest.id + ".live.txt";
    var put1 = function (st) {
      put("tracks", C.normTrack(Object.assign({}, C.find(data, "tracks", dest.id), { lv: { id: lv.id, name: lv.name, st: st } })));
    };
    if (!fs || !lv.b64) { put1(""); return Promise.resolve(); }
    return Promise.resolve(fs.mkdir ? fs.mkdir(BR_DIR) : null).then(function () {
      return fs.writeBlob(path, new Blob([lv.b64], { type: "text/plain" }));
    }).then(function () { put1(path); }, function () { put1(""); });
  }

  // ---------- 8b. Keyboard: MIDI and the built-in synth ----------
  // Notes from a MIDI keyboard (Web MIDI) or from the keys on screen play
  // a small synth (midi.js) that is heard at once. With an instrument
  // track armed or selected, the keys play its instrument and Record
  // takes the notes into a MIDI clip; on an audio track, with the panel
  // open, Record takes the synth as audio.
  var M = window.StudioMidi;
  var synth = null, synthOut = null, midiAcc = null, held = {}, sLive = null;
  function synthBus(a) {
    if (!synthOut) {
      synthOut = a.createGain();
      synthOut.gain.value = Math.pow(prefs.svol / 100, 2);
      synthOut.connect(analyser || a.destination);          // heard straight away, like the click
      synth = new M.Synth(a, synthOut);
      synth.setPreset(kbSound());
    }
    return synthOut;
  }
  // the instrument track the keys play: the armed one, else the selected one
  function kbTarget() {
    if (!proj) return null;
    var a = C.find(data, "tracks", prefs.arm), s = C.find(data, "tracks", selTrack);
    if (a && a.p === proj.id) return isInst(a) ? a : null;   // the same track Record would use
    return s && s.p === proj.id && isInst(s) ? s : null;
  }
  function kbSound() { var tr = kbTarget(); return tr ? instOf(tr) : prefs.snd; }
  // keep the panel and the synth in step with the target track
  function syncKb() {
    var tr = kbTarget(), snd = kbSound(), sel = $("kb-snd");
    if (synth && synth.preset !== M.PRESETS[snd] && M.PRESETS[snd]) { synth.allOff(); held = {}; synth.setPreset(snd); }
    var sp = smpOf(tr);
    if (sLive && (!sp || sLive.inst !== SND.get(sp))) { sLive.allOff(); sLive = null; held = {}; }
    if (sp && !SND.get(sp) && actx) loadSmps(actx, [sp], syncKb);
    if (sel && FX && sel.querySelectorAll("option").length !== soundCount()) fillSounds(sel);
    if (sel && document.activeElement !== sel) sel.value = soundValue(sel, tr, snd);
    var tl = $("kb-target");
    if (tl) { tl.hidden = !tr; tl.textContent = tr ? t("mi.target", { name: tr.name }) : ""; }
  }

  // ---------- 8c. Recording notes into a MIDI clip ----------
  var midiRec = null;            // { tid, from, t0, lat, open: { note: [ctxTime, vel] }, sus, susHeld: {}, notes: [] }
  function startMidiRec(tr) {
    var a = audio();
    if (!a) { showToast(t("toast.noAudio")); return; }
    if (!keysOpen()) toggleKeys();
    prefs.arm = tr.id; savePrefs();
    if (playing) { playhead = position(); stopNodes(); }
    resume();
    getSynth();
    syncKb();
    var lp = proj.loop.on && playhead < proj.loop.b ? { a: proj.loop.a, b: proj.loop.b } : null, go = recStart();   // R3: loop rounds become takes
    midiRec = { tid: tr.id, from: go.from, t0: 0, lat: (a.outputLatency || 0) + (a.baseLatency || 0), open: {}, sus: false, susHeld: {}, notes: [],
                loop: lp, keepA: go.keepA, keepB: go.keepB };
    recording = true;
    playhead = go.from;
    play(go.from, { noLoop: !lp, open: true, delay: go.delay, cin: go.cin });
    if (!playing) { recording = false; midiRec = null; renderPlayState(); return; }
    midiRec.t0 = playing.t0;
    renderAll();
    if (go.cin.length || go.punch) recSay(go); else live(t("mi.recMidi", { name: tr.name }));
  }
  // project time (seconds from the take's start) of context time `ct`
  function recAt(ct) { return ct - midiRec.t0 - midiRec.lat; }
  function recEvent(type, note, vel, ct) {
    var r = midiRec;
    if (!r || !recording) return;
    if (ct == null) ct = actx.currentTime;
    if (type === "on") {
      if (r.open[note]) recEnd(note, ct);
      delete r.susHeld[note];
      r.open[note] = [ct, vel];
    } else if (type === "off") {
      if (!r.open[note]) return;
      if (r.sus) r.susHeld[note] = ct; else recEnd(note, ct);
    } else if (type === "sus") {
      r.sus = vel;
      if (!vel) Object.keys(r.susHeld).forEach(function (n) { recEnd(+n, ct); });
    }
  }
  // a controller move while recording (the sustain pedal is played through the notes)
  function recCc(ctl, v, ct) {
    var r = midiRec;
    if (!r || !recording || (r.cc || []).length >= C.MAX_CC) return;
    (r.cc = r.cc || []).push([recAt(ct), ctl, v]);        // R3: the count-in's moves go in notesWindow
  }
  function recEnd(note, ct) {
    var r = midiRec, o = r.open[note];
    delete r.open[note]; delete r.susHeld[note];
    if (!o || r.notes.length >= C.MAX_NOTES) return;
    var s = recAt(o[0]), e = Math.max(s + C.MIN_NOTE, recAt(ct));   // R3: before 0 = the count-in (notesWindow)
    r.notes.push([note, s, e - s, o[1]]);
  }
  function stopMidiRec() {
    var r = midiRec, a = actx, end = a ? recAt(a.currentTime) : 0;
    Object.keys(r.open).forEach(function (n) { recEnd(+n, a.currentTime); });
    midiRec = null;
    recording = false;
    stopNodes();
    if (synth || sLive) { kbAllOff(); renderKeys(); }
    renderPlayState();
    var tr = C.find(data, "tracks", r.tid);
    // R3: the count-in goes (a note up to 50 ms early starts on the beat), the punch window is kept
    var x0 = Math.max(0, (r.keepA != null ? r.keepA : r.from) - r.from), x1 = r.keepB != null ? r.keepB - r.from : Infinity;
    var w = C.notesWindow(r.notes, r.cc, x0, x1, 0.05);
    if (!w.n.length) { showToast(t("toast.recEmpty")); renderAll(); return; }
    if (!tr || !proj || tr.p !== proj.id) { showToast(t("toast.recFail")); renderAll(); return; }
    if (allClips().length >= C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); renderAll(); return; }
    var len = Math.max(Math.min(end, x1) - x0, N.notesEnd(w.n), C.MIN_LEN), kept = 0;
    edit(function () {
      var clip = C.normClip({ id: C.newId("c", Math.random), m: 0, p: proj.id, t: tr.id, at: r.from + x0, off: 0, len: len, n: w.n, cc: w.cc });
      if (r.loop) kept = landTake(tr, clip, r.loop);
      else put("clips", clip);
    });
    playhead = r.from + x0;
    renderPlayhead();
    showToast(kept > 1 ? t("tl.rounds", { n: kept, name: tr.name }) : t("mi.recSaved", { n: w.n.length, name: tr.name }));
  }
  function getSynth() { var a = audio(); if (!a) return null; resume(); synthBus(a); return synth; }
  // what the keys play: the target track's sample instrument once it is here, else the synth
  function kbPlayer() {
    var sp = smpOf(kbTarget()), si = sp ? SND.get(sp) : null, sy = getSynth();
    if (!si || !sy) return sy;
    if (!sLive || sLive.inst !== si) { if (sLive) sLive.allOff(); sLive = new SFZ.Live(actx, synthOut, si); }
    return sLive;
  }
  function kbAllOff() { if (synth) synth.allOff(); if (sLive) sLive.allOff(); held = {}; }
  function keysOpen() { return !$("keys").hidden; }
  function toggleKeys() {
    var k = $("keys"), open = k.hidden;
    k.hidden = !open;
    $("keys-btn").classList.toggle("on", open);
    $("keys-btn").setAttribute("aria-pressed", open ? "true" : "false");
    if (open) { renderKeys(); getSynth(); syncKb(); }
    else kbAllOff();
    renderLanes();
  }
  function renderKeys() {
    var host = $("kb-keys"), base = 48 + 12 * prefs.oct, whites = 0, n;
    host.innerHTML = "";
    for (n = base; n <= base + 24; n++) if (!M.isBlack(n)) whites++;
    var wi = 0;
    for (n = base; n <= base + 24; n++) {
      var black = M.isBlack(n), b = el("button", "kb-key " + (black ? "b" : "w") + (held[n] ? " on" : ""));
      b.type = "button";
      b.setAttribute("data-n", String(n));
      setLabel(b, M.noteName(n));
      if (black) { b.style.left = "calc(" + (wi / whites * 100) + "% - " + (50 / whites * 0.62) + "%)"; b.style.width = (100 / whites * 0.62) + "%"; }
      else { b.style.left = (wi / whites * 100) + "%"; b.style.width = (100 / whites) + "%"; wi++; }
      if (!black && n % 12 === 0) b.appendChild(el("span", "kb-c", M.noteName(n)));
      host.appendChild(b);
    }
    $("kb-oct").textContent = t("kb.oct", { n: prefs.oct > 0 ? "+" + prefs.oct : String(prefs.oct) });
    $("kb-oct-dn").disabled = prefs.oct <= -2;
    $("kb-oct-up").disabled = prefs.oct >= 2;
  }
  function lightKey(n, on) {
    if (on) held[n] = true; else delete held[n];
    var b = document.querySelector('#kb-keys [data-n="' + n + '"]');
    if (b) b.classList.toggle("on", !!on);
  }
  // the target track when a NULL instrument plays it (the keys go there instead of the synth)
  function nxKeys() { var tr = kbTarget(); return nxOf(tr) ? tr : null; }
  function play1(n, vel) {
    var nt = nxKeys();
    if (nt) nxNote(nt, 0x99, n, vel);
    else { var sy = kbPlayer(); if (!sy) return; sy.noteOn(n, vel); }
    lightKey(n, true); recEvent("on", n, vel);
    if (Roll) Roll.stepKey("on", n, vel);
  }
  function stop1(n) {
    var nt = nxKeys();
    if (nt) nxNote(nt, 0x89, n, 0);
    else { if (synth) synth.noteOff(n); if (sLive) sLive.noteOff(n); }
    lightKey(n, false); recEvent("off", n, 0);
    if (Roll) Roll.stepKey("off", n, 0);
  }
  function onMidi(e) {
    if (ioLive && ioLive.inst) return;          // orOS Bridge plays this keyboard's notes itself
    var m = M.parse(e.data), sy = m && kbPlayer();
    if (!sy) return;
    var nt = nxKeys();
    if (nt && (m.type === "on" || m.type === "off")) nxNote(nt, m.type === "on" ? 0x99 : 0x89, m.note, m.type === "on" ? m.vel : 0);
    else if (!nt) sy.midi(m);
    if (m.type === "on") lightKey(m.note, true);
    else if (m.type === "off") lightKey(m.note, false);
    if (midiRec) {
      // the event's own time (performance clock) on the audio clock
      var ct = actx.currentTime - (typeof e.timeStamp === "number" && e.timeStamp > 0 ? Math.max(0, Math.min(0.5, (performance.now() - e.timeStamp) / 1000)) : 0);
      if (m.type === "on" || m.type === "off") recEvent(m.type, m.note, m.vel, ct);
      else if (m.type === "cc" && m.cc === 64) recEvent("sus", 0, m.val >= 64, ct);
      else if (m.type === "cc") recCc(m.cc, m.val, ct);
      else if (m.type === "bend") recCc(C.CC_BEND, m.val - 8192, ct);
    }
    if (Roll && (m.type === "on" || m.type === "off")) Roll.stepKey(m.type, m.note, m.vel);
  }
  function bindMidi() {
    if (!midiAcc) return;
    var names = [];
    midiAcc.inputs.forEach(function (inp) { inp.onmidimessage = onMidi; names.push(C.clipLine(inp.name || "MIDI", 40)); });
    $("kb-status").textContent = names.length ? t("kb.inputs", { names: names.join(", ") }) : t("kb.none");
    $("kb-connect").hidden = true;
  }
  // `ask`: from the button (this may show the browser's question)
  function midiConnect(ask) {
    if (!M.supported()) { if (ask) $("kb-status").textContent = t("kb.noMidi"); return; }
    M.access().then(function (acc) {
      midiAcc = acc;
      if (!prefs.midi) { prefs.midi = true; savePrefs(); }
      acc.onstatechange = bindMidi;
      bindMidi();
    }, function () {
      if (prefs.midi) { prefs.midi = false; savePrefs(); }
      if (ask) $("kb-status").textContent = t("kb.denied");
    });
  }
  function wireKeys2() {
    $("keys-btn").innerHTML = ICON.piano;
    setLabel($("keys-btn"), t("btn.keys"));
    $("keys-btn").addEventListener("click", toggleKeys);
    $("kb-close").innerHTML = ICON.close; setLabel($("kb-close"), t("btn.close"));
    $("kb-close").addEventListener("click", toggleKeys);
    $("kb-oct-dn").innerHTML = ICON.minus; setLabel($("kb-oct-dn"), t("kb.octDown"));
    $("kb-oct-up").innerHTML = ICON.plus; setLabel($("kb-oct-up"), t("kb.octUp"));
    $("kb-oct-dn").addEventListener("click", function () { kbAllOff(); prefs.oct = Math.max(-2, prefs.oct - 1); savePrefs(); renderKeys(); });
    $("kb-oct-up").addEventListener("click", function () { kbAllOff(); prefs.oct = Math.min(2, prefs.oct + 1); savePrefs(); renderKeys(); });
    var snd = $("kb-snd");
    fillSounds(snd);
    snd.value = prefs.snd;
    snd.addEventListener("change", function () {
      var tr = kbTarget();
      if (tr) { setSound(tr, snd.value); renderTrackDlgIfOpen(); }   // the sound of an instrument track is its instrument
      else if (M.PRESETS[snd.value]) { prefs.snd = snd.value; savePrefs(); }
      else { snd.value = prefs.snd; return; }                        // a NULL instrument needs an instrument track
      kbAllOff();
      if (synth && M.PRESETS[snd.value]) synth.setPreset(snd.value);
      syncKb();
    });
    var sv = $("kb-vol");
    sv.value = String(prefs.svol);
    sv.addEventListener("input", function () {
      prefs.svol = parseInt(sv.value, 10) || 0; savePrefs();
      if (synthOut) synthOut.gain.setTargetAtTime(Math.pow(prefs.svol / 100, 2), actx.currentTime, 0.02);
    });
    $("kb-connect").addEventListener("click", function () { midiConnect(true); });
    $("kb-status").textContent = M.supported() ? "" : t("kb.noMidi");
    $("kb-connect").hidden = !M.supported();
    // keys on screen: press, slide across with the mouse held, release
    var keys = $("kb-keys"), downs = {};
    function keyOf(e) { var b = e.target.closest && e.target.closest(".kb-key"); return b ? +b.getAttribute("data-n") : -1; }
    function velOf(e, b) { var r = b.getBoundingClientRect(); return Math.round(40 + 87 * clamp((e.clientY - r.top) / Math.max(1, r.height), 0, 1)); }
    keys.addEventListener("pointerdown", function (e) {
      var n = keyOf(e);
      if (n < 0) return;
      e.preventDefault();
      try { e.target.closest(".kb-key").releasePointerCapture(e.pointerId); } catch (err) {}
      downs[e.pointerId] = n;
      play1(n, velOf(e, e.target.closest(".kb-key")));
    });
    keys.addEventListener("pointerover", function (e) {
      if (!(e.pointerId in downs)) return;
      var n = keyOf(e);
      if (n < 0 || n === downs[e.pointerId]) return;
      stop1(downs[e.pointerId]);
      downs[e.pointerId] = n;
      play1(n, velOf(e, e.target.closest(".kb-key")));
    });
    var up = function (e) { if (e.pointerId in downs) { stop1(downs[e.pointerId]); delete downs[e.pointerId]; } };
    keys.addEventListener("pointerup", up);
    keys.addEventListener("pointercancel", up);
    keys.addEventListener("pointerleave", up);
    keys.addEventListener("keydown", function (e) {
      var n = keyOf(e);
      if (n < 0 || (e.key !== "Enter" && e.key !== " ")) return;
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat) play1(n, 100);
    });
    keys.addEventListener("keyup", function (e) {
      var n = keyOf(e);
      if (n >= 0 && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); stop1(n); }
    });
    // allowed before: reconnect without asking
    if (prefs.midi) M.known().then(function (ok) { if (ok) midiConnect(false); });
  }

  // ---------- 8d. MIDI clips: piano roll, .mid files, loops ----------
  var Roll = null;               // piano roll and loop browser (roll.js)
  var L = window.StudioLoops;
  // project time -> the bar it is in starts at / the next bar line
  function barFloor(sec) { var l = C.barLines(tmap(), 0, sec + 1e-6); return l.length ? l[l.length - 1].t : 0; }
  function barCeil(sec) { var l = C.barLines(tmap(), Math.max(0, sec - 1e-6), sec + 2 * C.barSec(C.MIN_BPM, 7), 1, 1); return l.length ? l[0].t : sec; }
  function barAt(sec) { var g = C.segAt(tmap(), sec); return C.barSec(g.bpm, g.sig); }
  function newMidiClip(tid, at) {
    var tr = C.find(data, "tracks", tid);
    if (!tr || !proj) return;
    if (allClips().length >= C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); return; }
    var c = C.normClip({ id: C.newId("c", Math.random), m: 0, p: proj.id, t: tid, at: barFloor(at), off: 0, len: barAt(at) * 2, n: [] });
    edit(function () { put("clips", c); selClip = c.id; selTrack = tid; });
    openRoll(c.id);
  }
  function openRoll(id) {
    var c = C.find(data, "clips", id);
    if (!c || !C.isMidi(c)) return;
    selClip = id; selTrack = c.t;
    renderRows();
    Roll.open(id);
  }
  // notes of a clip changed: grow the clip to the next bar line when notes reach past its end
  function withNotes(c, notes) {
    var n = Object.assign({}, c, { n: notes }), end = N.notesEnd(notes.filter(function (q) { return q[1] >= c.off; }));
    if (end > c.off + c.len + 1e-6) n.len = Math.min(C.MAX_SEC, barCeil(c.at - c.off + end) - c.at);
    return C.normClip(n) || c;
  }
  function setNotes(cid, notes, opts) {
    var c = C.find(data, "clips", cid);
    if (!c) return;
    edit(function () { put("clips", withNotes(c, notes)); }, opts);
  }
  // STUDIO-DAW D5: a MIDI clip's controller points
  function withCcPts(c, cc) { var n = Object.assign({}, c, { cc: cc }); if (!cc.length) delete n.cc; return C.normClip(n) || c; }
  function setCc(cid, cc, opts) {
    var c = C.find(data, "clips", cid);
    if (!c) return;
    edit(function () { put("clips", withCcPts(c, cc)); }, opts);
  }
  function liveCc(cid, cc) {
    var c = C.find(data, "clips", cid);
    if (!c) return;
    put("clips", withCcPts(c, cc));
    if (Roll) Roll.render();
  }
  function liveNotes(cid, notes) {
    var c = C.find(data, "clips", cid);
    if (!c) return;
    put("clips", withNotes(c, notes));
    renderLanesFast();
  }
  // the end of a gesture made of live changes: one undo step
  function commit(before) {
    if (snapshot() === before) { renderAll(); return; }
    undoStack.push(before);
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack = [];
    changed();
  }
  // a short note on an instrument (piano roll keys, a note drawn); tid:
  // the track, whose NULL instrument plays it when it has one
  function audition(p, v, inst, tid) {
    var a = audio();
    if (!a) return;
    resume();
    var tr = tid ? C.find(data, "tracks", tid) : null;
    if (nxOf(tr)) { nxNote(tr, 0x99, p, v); nxNote(tr, 0x89, p, 0, 0.28); return; }
    var si = smpOf(tr) ? SND.get(tr.smp) : null;
    if (si) { SFZ.playNote(a, synthBus(a), si, p, v, a.currentTime + 0.005, 0.28, 1); return; }
    M.playNote(a, synthBus(a), inst, p, v, a.currentTime + 0.005, 0.28, 1);
  }
  // one MIDI message to a track's NULL instrument, now or `later` seconds from now (preview chain)
  function nxNote(tr, status, p, v, later) {
    var a = audio();
    if (!a) return;
    resume();
    var tid = tr.id;
    FX.preview(a, tid, synthBus(a)).then(function (ok) {
      if (ok) FX.previewMidi(tid, [[a.currentTime + (later || 0), status, p, v]]);
    });
  }

  // .mid files
  function readBytes(f) { return f.arrayBuffer().then(function (b) { return new Uint8Array(b); }); }
  function isMidiFile(f) { return /\.(mid|midi|smf|kar|rmi)$/i.test(f.name || "") || /midi/.test(f.type || ""); }
  // one or more parts of a .mid file onto tracks: the selected instrument
  // track for a single part, else new instrument tracks
  function importMidi(f) {
    return readBytes(f).then(function (bytes) {
      var song;
      try { song = N.readSmf(bytes); } catch (e) { showToast(t("mi.badMidi", { name: f.name })); return false; }
      return placeSong(song, f);
    });
  }
  // NOTE-1: a MusicXML score (.musicxml, .xml, or .mxl zipped) the same way
  function isScoreFile(f) { return /\.(musicxml|mxl|xml)$/i.test(f.name || "") || /musicxml/.test(f.type || ""); }
  function mxLoad() { return lazyScript("musicxml.js", "StudioMusicXml"); }
  var MAX_SCORE = 20 * 1024 * 1024;
  function scoreText(f) {
    return f.slice(0, 2).arrayBuffer().then(function (b) {
      var u = new Uint8Array(b);
      if (!(u[0] === 0x50 && u[1] === 0x4b)) return f.size > MAX_SCORE ? Promise.reject(new Error("size")) : f.text();
      return lazyScript("../designkit/zipin.js", "orosZipIn").then(function (Z) { return Z.list(f); }).then(function (list) {
        var by = {};
        list.forEach(function (e) { by[e.name] = e; });
        var cont = by["META-INF/container.xml"];
        return (cont ? cont.get(1024 * 1024).then(function (b) { return b.text(); }) : Promise.resolve("")).then(function (ct) {
          var rf = /full-path\s*=\s*"([^"]+)"/.exec(ct), path = rf ? rf[1] : "";
          var e = by[path] || list.filter(function (x) { return /\.(musicxml|xml)$/i.test(x.name) && x.name.indexOf("META-INF/") !== 0; })[0];
          if (!e) throw new Error("notscore");
          return e.get(MAX_SCORE).then(function (b) { return b.text(); });
        });
      });
    });
  }
  function importScore(f) {
    return Promise.all([mxLoad(), scoreText(f)]).then(function (r) {
      var MX = r[0], sc;
      try { sc = MX.read(r[1]); } catch (e) { showToast(t("mi.badScore", { name: f.name })); return false; }
      if (!allClips().length && !proj.key) {                                   // an empty project takes the score's key
        var k = MX.studioKey(sc.key);
        if (k) put("projects", Object.assign({}, proj, { key: k }));
      }
      return placeSong({ bpm: sc.bpm, sig: sc.sig, tracks: sc.parts.map(function (p) {
        return { name: p.name, prog: p.prog, ch: p.drums ? 9 : 0, notes: p.notes };
      }) }, f);
    }, function () { showToast(t("mi.badScore", { name: f.name })); return false; });
  }
  // the parts of a read file onto tracks (song: { bpm, sig: [n, d], tracks: [{ name, prog, ch, notes in beats }] })
  function placeSong(song, f) {
    if (song && Array.isArray(song.tracks)) {
      var parts = song.tracks.filter(function (p) { return p.notes.length; });
      if (!parts.length) { showToast(t("mi.noNotes", { name: f.name })); return false; }
      if (!allClips().length && Math.abs(song.bpm - proj.bpm) > 0.01) {             // an empty project takes the file's tempo
        put("projects", Object.assign({}, proj, { bpm: Math.round(song.bpm), sig: song.sig && C.SIGS.indexOf(song.sig[0]) >= 0 && song.sig[1] === 4 ? song.sig[0] : proj.sig }));
      }
      var base = C.clipLine(f.name.replace(/\.[^.]+$/, ""), C.MAX_NAME), count = 0, sel = C.find(data, "tracks", selTrack);
      parts.forEach(function (p, i) {
        if (allClips().length >= C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); return; }
        var inst = N.instFor(p.prog, p.ch), tr = parts.length === 1 && sel && sel.p === proj.id && isInst(sel) ? sel : null;
        if (!tr) tr = addTrack(C.clipLine(p.name || (parts.length > 1 ? base + " " + (i + 1) : base), C.MAX_NAME) || null, inst);
        if (!tr) return;
        var notes = N.toSec(p.notes, proj.bpm), end = N.notesEnd(notes);
        put("clips", C.normClip({ id: C.newId("c", Math.random), m: 0, p: proj.id, t: tr.id, at: playhead, off: 0,
                                  len: Math.max(C.MIN_LEN, barCeil(playhead + end) - playhead), name: p.name || base, n: notes }));
        count += notes.length;
      });
      if (count) showToast(t("mi.imported", { n: count, name: f.name }));
      return count > 0;
    }
    return false;
  }
  // replace the notes of a clip with a file's (all its parts)
  function importMidiInto(cid) {
    pickFilesP(".mid,.midi,audio/midi,audio/x-midi").then(function (files) {
      var f = files && files[0], c = C.find(data, "clips", cid);
      if (!f || !c) return;
      readBytes(f).then(function (bytes) {
        var song;
        try { song = N.readSmf(bytes); } catch (e) { showToast(t("mi.badMidi", { name: f.name })); return; }
        var all = [];
        song.tracks.forEach(function (p) { all = all.concat(p.notes); });
        if (!all.length) { showToast(t("mi.noNotes", { name: f.name })); return; }
        var notes = N.toSec(all, proj.bpm).slice(0, C.MAX_NOTES).map(function (q) { return [q[0], q[1] + c.off, q[2], q[3]]; });
        var ly = song.tracks.map(function (p) { return p.ly || ""; }).filter(Boolean)[0];   // TH-4: the file's lyric events
        if (ly) edit(function () { put("clips", C.normClip(Object.assign({}, withNotes(c, notes), { ly: ly })) || withNotes(c, notes)); });
        else setNotes(cid, notes);
        showToast(t("mi.imported", { n: notes.length, name: f.name }));
      });
    });
  }
  function midiPart(tr, notes) {
    var inst = instOf(tr);
    return { name: tr ? tr.name : "", ch: inst === "drums" ? 9 : 0, prog: inst === "drums" ? null : N.programFor(inst), notes: N.toBeats(notes, proj.bpm) };
  }
  function saveMidi(bytes, name) { saveBlob(new Blob([bytes], { type: "audio/midi" }), C.fileName(name, "mid"), "audio/midi", "MIDI", ".mid"); }
  // a clip: its window's notes from 0 (type 0)
  // TH-4: with lyrics, theory.js turns them into lyric events first
  function withTheory(need, fn) { if (!need || window.StudioTheory) fn(); else cmdLoad().then(fn, fn); }
  // the lyric events of clip c in seconds from `zero`: [[beat, syllable]]
  function smfLy(c, zero) {
    var TH = window.StudioTheory;
    if (!c.ly || !TH) return [];
    var ns = C.clipNotes(c, 0, C.MAX_SEC).map(function (q) { return [q.p, q.at - zero, q.end - q.at, q.v]; });
    return TH.smfLyrics(ns, c.ly, 0.03).map(function (y) { return [y[0] * proj.bpm / 60, y[1]]; });
  }
  function exportClipMidi(cid) {
    var c = C.find(data, "clips", cid);
    if (!c || !C.isMidi(c)) return;
    var notes = C.clipNotes(c, c.at, C.clipEnd(c)).map(function (q) { return [q.p, q.at - c.at, q.end - q.at, q.v]; });
    if (!notes.length) { showToast(t("mi.noNotes", { name: clipName(c) })); return; }
    var tr = C.find(data, "tracks", c.t);
    withTheory(!!c.ly, function () {
      var part = midiPart(tr, notes);
      part.lyrics = smfLy(c, c.at);
      saveMidi(N.writeSmf({ bpm: proj.bpm, sig: proj.sig, name: clipName(c), tracks: [part] }, 0), clipName(c));
    });
  }
  // a track: all its MIDI clips, in project time (type 1)
  function exportTrackMidi(tid) {
    var tr = C.find(data, "tracks", tid);
    if (!tr) return;
    var notes = [];
    clipsOf(tid).forEach(function (c) { if (c.mu !== 1) C.clipNotes(c, 0, C.MAX_SEC).forEach(function (q) { notes.push([q.p, q.at, q.end - q.at, q.v]); }); });
    if (!notes.length) { showToast(t("mi.noNotes", { name: tr.name })); return; }
    var sung = clipsOf(tid).filter(function (c) { return c.mu !== 1 && c.ly; });
    withTheory(sung.length > 0, function () {
      var part = midiPart(tr, notes);
      part.lyrics = [];
      sung.forEach(function (c) { smfLy(c, 0).forEach(function (y) { part.lyrics.push(y); }); });
      saveMidi(N.writeSmf({ bpm: proj.bpm, sig: proj.sig, name: proj.name || tr.name, tracks: [part] }, 1), tr.name);
    });
  }
  function pickFilesP(accept) {
    var dlg = dialogHost();
    return Promise.resolve(dlg && typeof dlg.openFiles === "function" ? dlg.openFiles(accept) : localPickFiles(accept));
  }

  // Loops: onto an instrument track for the same kind of sound, else a new one
  function sameKind(a, b) { return (a === "drums") === (b === "drums"); }
  function addLoop(loop, tid, at) {
    if (!ensureProject()) return;
    if (allClips().length >= C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); return; }
    var name = Roll.loopName(loop), placed = null;
    edit(function () {
      var tr = tid ? C.find(data, "tracks", tid) : null;
      if (!tr) { var s = C.find(data, "tracks", selTrack); if (s && s.p === proj.id && isInst(s) && sameKind(instOf(s), loop.inst)) tr = s; }
      if (tr && !(isInst(tr) && sameKind(instOf(tr), loop.inst))) tr = null;
      if (!tr) tr = addTrack(t("snd." + loop.inst), loop.inst);
      if (!tr) return;
      var start = at == null ? barFloor(playhead) : Math.max(0, at);
      var c = C.normClip({ id: C.newId("c", Math.random), m: 0, p: proj.id, t: tr.id, at: start, off: 0,
                           len: L.beatsOf(loop) * C.beatSec(proj.bpm), name: name, n: N.toSec(L.notesOf(loop), proj.bpm) });
      put("clips", c);
      selClip = c.id; selTrack = tr.id;
      placed = tr;
    });
    if (placed) live(t("lp.added", { name: name, track: placed.name }));
  }
  function dropLoop(loop, x, y) {
    var view = $("view").getBoundingClientRect();
    if (x < view.left || x > view.right || y < view.top || y > view.bottom) return;
    var tid = laneAt(x, y);
    addLoop(loop, tid || null, snapP(secAt(x), "bar"));
  }
  function dropHint(x, y) {
    [].forEach.call(document.querySelectorAll("#rows .row.track.drop"), function (r) { r.classList.remove("drop"); });
    if (x == null) return;
    var tid = laneAt(x, y), row = tid && document.querySelector('#rows .row.track[data-t="' + tid + '"]');
    if (row) row.classList.add("drop");
  }
  // ---------- Publish as podcast (podcast.js + podcastui.js, wave P1) ----------
  var Pod = null;
  // STUDIO-LAZY (Wave D): the podcast publisher (podcastui.js +
  // ghpages.js) and Studio Remote (remote.js + the QR encoder) are not
  // start-up scripts any more; each loads (precached, in order) on the
  // first press that needs it. podcast.js stays at start-up: the
  // timeline draws the episode's chapter marks with it.
  var lateP = {};
  function lateLoad(files) {
    var key = files.join(",");
    if (!lateP[key]) {
      lateP[key] = files.reduce(function (p, f) {
        return p.then(function () {
          return new Promise(function (ok, fail) {
            var s = document.createElement("script");
            s.src = f + "?v=" + VER;
            s.async = false;
            s.onload = ok; s.onerror = function () { fail(new Error(f)); };
            document.head.appendChild(s);
          });
        });
      }, Promise.resolve());
      lateP[key].catch(function () { delete lateP[key]; });
    }
    return lateP[key];
  }
  var POD_FILES = ["ghpages.js", "podcastui.js"];
  function podReady() {
    if (Pod) return Promise.resolve(Pod);
    return (window.StudioPodcastUI ? Promise.resolve() : lateLoad(POD_FILES)).then(function () {
      if (!Pod) makePodcast();
      if (!Pod) throw new Error("podcast");
      return Pod;
    });
  }
  function podSoon(fn) {
    podReady().then(fn, function () { showToast(t("toast.lateFail")); });
  }
  function podSetProject(fields, opts) {
    var pid = opts && opts.pid || (proj && proj.id), p = pid && C.find(data, "projects", pid);
    if (!p) return;
    var n = Object.assign({}, p);
    Object.keys(fields).forEach(function (k) { if (fields[k] === undefined) delete n[k]; else n[k] = fields[k]; });
    if (proj && pid === proj.id) edit(function () { put("projects", n); });
    else { put("projects", n); save(); }
  }
  function makePodcast() {
    if (!window.StudioPodcastUI || !window.StudioPodcast) return;
    Pod = window.StudioPodcastUI({
      t: t, lang: LANG, encoder: E, soon: soon,
      data: function () { return data; }, proj: function () { return proj; },
      setProject: podSetProject,
      putShow: function (x) { if (!Array.isArray(data.shows)) data.shows = []; put("shows", Object.assign({}, x)); save(); },
      removeShow: function (id) { if (Array.isArray(data.shows)) { remove("shows", id); save(); } },
      newId: function (kind) { return C.newId(kind, Math.random); },
      playhead: function () { return playing ? position() : playhead; },
      seek: function (sec) { seek(sec); },
      fmtTime: C.fmtTime,
      renderMix: function (r, rate) { return renderMix(r, rate); },
      mixParts: function (r, rate, onPart, progress) { return mixParts(r, rate, onPart, progress); },
      mixLen: function (r, rate) { return C.partPlan(r, rate).reduce(function (n, p) { return n + p.len; }, 0); },
      mixRange: function () { return proj ? C.exportRange(proj, projClips()) : null; },
      mixProblem: function () {
        var clips = projClips(), seq = proj && proj.loop.on && tracks().some(function (tr) { return !!nxOf(tr); });
        if (!proj || !(clips.length || seq)) return "export.empty";
        var r = C.exportRange(proj, clips);
        if (r.b - r.a < C.MIN_LEN) return "export.empty";
        if (clips.some(function (c) { return !C.isMidi(c) && C.clipEnd(c) > r.a && c.at < r.b && !buffers[c.s]; })) return "toast.missing";
        if (!(window.OfflineAudioContext || window.webkitOfflineAudioContext)) return "toast.noAudio";
        return "";
      },
      fs: musicFs, dialog: dialogHost, pickLocal: function (accept) { return localPickFiles(accept).then(function (l) { return l && l[0] || null; }); },
      credits: function () { return proj ? creditsText(C.credits(data, proj.id).concat(smpCredits())) : ""; },
      saveFile: saveFileP, toast: showToast, showDlg: showDlg, hideDlg: hideDlg, radioChips: radioChips, shellOpen: shellOpen
    });
  }
  function makeRoll() {
    Roll = window.StudioRoll({
      C: C, N: N, M: M, L: L, t: t, el: el, setLabel: setLabel, ICON: ICON, numTxt: numTxt,
      data: function () { return data; }, proj: function () { return proj; },
      pref: function (k, v) { if (v === undefined) return prefs[k]; prefs[k] = v; savePrefs(); return v; },
      setNotes: setNotes, liveNotes: liveNotes, snapshot: snapshot, commit: commit, burst: burst, setCc: setCc, liveCc: liveCc,
      clips: function () { return projClips(); }, tracks: tracks, openClip: function (id) { openRoll(id); },
      kbConnect: function () { midiConnect(true); },
      undo: undo, redo: redo, canUndo: function () { return undoStack.length > 0 && !recording; }, canRedo: function () { return redoStack.length > 0 && !recording; },
      position: function () { return playing ? position() : playhead; }, isPlaying: function () { return !!playing; },
      seek: seek, togglePlay: function () { if (proj) togglePlay(); },
      audition: audition, audio: function () { var a = audio(); if (a) resume(); return a; },
      previewOut: function () { return actx ? synthBus(actx) : null; },
      showToast: showToast, live: live, showDlg: showDlg, hideDlg: hideDlg,
      importMidiInto: importMidiInto, exportClipMidi: exportClipMidi,
      theory: function () { return cmdLoad().then(function () { return window.StudioTheory; }); },
      addLoop: addLoop, dropLoop: dropLoop, dropHint: dropHint,
      layout: function () { renderLanes(); },
      closed: function () { renderAll(); }
    });
  }

  // ---------- The Mixer (mixer.js, STUDIO-DAW D2) ----------
  var Mixer = null;
  function setChain(key, items, opts) {
    if (key === "master") setProject({ fx: C.normFx(items) }, opts);
    else if (/^kc/.test(key)) {
      var c = C.find(data, "clips", key.slice(1));
      if (c) edit(function () { put("clips", C.normClip(Object.assign({}, c, { fx: C.normFx(items, C.MAX_TAKE_FX) }))); }, opts);
    } else setTrack(key, { fx: C.normFx(items) }, opts);
    FX.render();
  }
  function toggleMixer() {
    if (!ensureProject()) return;
    if (Mixer) { Mixer.toggle(); return; }
    lazyScript("mixer.js", "StudioMixer").then(function (make) {
      if (Mixer) return;
      Mixer = make({
        C: C, t: t, el: el, setLabel: setLabel, dbTxt: dbTxt, panTxt: panTxt, live: live, showToast: showToast,
        proj: function () { return proj; }, tracks: tracks, burst: burst,
        setTrack: setTrack, setProject: setProject, setChain: setChain,
        fxName: function (id) { return FX.nameOf(id); }, fxMovable: function (items, i, d) { return FX.movable(items, i, d); },
        openFx: function (key) { FX.open(key); }, openLoudness: openLoudness,
        armed: function () { return prefs.arm; }, arm: armTrack,
        selTrack: function () { return selTrack; }, selectTrack: function (id) { selTrack = id; renderRows(); },
        meter: function (id) { var n = trackNodes[id]; return n ? n.meter : null; }, masterMeter: function () { return analyser; },
        isPlaying: function () { return !!playing; }, tuner: openTuner,
        pref: function (k, v) { if (v === undefined) return prefs[k]; prefs[k] = v; savePrefs(); return v; },
        pressed: function (on) { $("mix-btn").classList.toggle("on", on); $("mix-btn").setAttribute("aria-pressed", on ? "true" : "false"); },
        layout: function () { if (proj) renderLanes(); }
      });
      Mixer.open();
    }, function () { showToast(t("mx.noLoad")); });
  }

  // ---------- Pocket (pocket.js, pocketcore.js, POCKET-1) ----------
  // Studio on a phone: pads and steps over the same project. Pocket keeps
  // its grid on project.pk and writes the chain of patterns as MIDI clips
  // (clip.pk = the letter) on its drum track; every change is one edit.
  var Pocket = null, pocketRender = null;
  function pocketTrack(kit, name) {
    var tr = addTrack(name || kit, "drums");
    if (!tr) return null;
    put("tracks", Object.assign({}, tr, { smp: kit }));
    return tr.id;
  }
  // a keys track (P2): a midi.js preset, or a pitched sounds.js pack played by its preset kind
  function pocketKeysTrack(sound, name) {
    var preset = window.StudioPocketCore && window.StudioPocketCore.SOUNDS.indexOf(sound) >= 0;
    var tr = addTrack(name || null, preset ? sound : "piano");
    if (!tr) return null;
    if (!preset) put("tracks", Object.assign({}, tr, { smp: sound }));
    return tr.id;
  }
  // C1: the chords, bass and lead NULL Changes plays, each on a track of its own (midi.js presets)
  function pocketChangesTracks(x) {
    var mk = function (key, inst) { var tr = addTrack(t(key), inst); return tr ? tr.id : null; };
    var tc = mk("pk.chords", "epiano"), tb = tc && mk("pk.bass", "bass"), tl = tb && mk("pk.lead", "lead");
    return tl ? { tc: tc, tb: tb, tl: tl } : null;
  }
  // the clips Pocket keeps on one track: one per pattern of the song, rewritten only where they differ
  // keep: { letter: 1 } patterns whose notes the full Studio changed (C1 chords): their clips keep those notes
  function pocketClips(tr, list, keep) {
    var have = C.allClipsOfTrack(data, tr.id).filter(function (c) { return C.isMidi(c) && c.pk; }).sort(function (a, b) { return a.at - b.at; });
    if (keep) list = list.map(function (q) {
      var c = keep[q.pk] && have.filter(function (h) { return h.pk === q.pk; })[0];
      return c ? Object.assign({}, q, { n: c.n }) : q;
    });
    list.forEach(function (q, i) {
      var c = have[i], same = c && c.pk === q.pk && c.at === q.at && c.len === q.len && c.off === 0 && JSON.stringify(c.n) === JSON.stringify(q.n);
      if (same) return;
      var row = C.normClip(Object.assign({ gain: 0, fi: 0, fo: 0 }, c || { id: C.newId("c", Math.random), m: 0, p: proj.id, t: tr.id },
        { at: q.at, off: 0, len: q.len, n: q.n, name: "Pocket " + q.pk, pk: q.pk }));
      if (row) put("clips", row);
    });
    have.slice(list.length).forEach(function (c) { remove("clips", c.id); });
  }
  // P4: the takes, as audio clips on the mic track wherever their pattern plays
  function pocketTakeClips(tr, list) {
    var have = C.allClipsOfTrack(data, tr.id).filter(function (c) { return !C.isMidi(c) && c.pk; }).sort(function (a, b) { return a.at - b.at; });
    list.forEach(function (q, i) {
      var c = have[i];
      if (c && c.pk === q.pk && c.s === q.s && c.at === q.at && c.off === q.off && c.len === q.len) return;
      var row = C.normClip(Object.assign({ gain: 0, fi: 0.005, fo: 0.01 }, c || { id: C.newId("c", Math.random), m: 0, p: proj.id, t: tr.id },
        { s: q.s, at: q.at, off: q.off, len: q.len, name: "Pocket " + q.pk, pk: q.pk }));
      if (row) put("clips", row);
    });
    have.slice(list.length).forEach(function (c) { remove("clips", c.id); });
  }
  function pocketApply(next, opts) {
    var PC = window.StudioPocketCore;
    if (!PC || !ensureProject()) return;
    edit(function () {
      var x = PC.norm(next);
      if (!x) return;
      var tr = C.find(data, "tracks", x.tr);
      if (!tr || tr.p !== proj.id) {                  // the drum track was deleted in the full Studio: a new one
        var id = pocketTrack(x.k, (SND.find(x.k) || {}).name || x.k);
        if (!id) return;
        x.tr = id; tr = C.find(data, "tracks", id);
      }
      var kt = null;
      if (x.ky) {
        kt = C.find(data, "tracks", x.ky.tr);
        if (!kt || kt.p !== proj.id) {                // the keys track too
          var kid = pocketKeysTrack(x.ky.s);
          if (kid) { x.ky.tr = kid; kt = C.find(data, "tracks", kid); } else { delete x.ky; kt = null; }
        }
      }
      var mt = null;
      if (x.mt) {
        mt = C.find(data, "tracks", x.mt);
        if ((!mt || mt.p !== proj.id) && x.tk) { var m2 = addTrack(t("pk.mic")); if (m2) { x.mt = m2.id; mt = m2; } else mt = null; }
        if (mt && mt.p !== proj.id) mt = null;
      }
      var cgt = null;
      if (x.cg) {                                    // C1: a chords, bass or lead track deleted in the full Studio comes back
        cgt = {};
        [["tc", "pk.chords", x.cg.s], ["tb", "pk.bass", "bass"], ["tl", "pk.lead", "lead"]].forEach(function (q) {
          var tt = C.find(data, "tracks", x.cg[q[0]]);
          if (!tt || tt.p !== proj.id) {
            var preset = PC.SOUNDS.indexOf(q[2]) >= 0, n2 = addTrack(t(q[1]), preset ? q[2] : "piano");
            if (n2 && !preset) put("tracks", Object.assign({}, n2, { smp: q[2] }));
            tt = n2 ? C.find(data, "tracks", n2.id) : null;
            if (tt) x.cg[q[0]] = tt.id;
          }
          cgt[q[0]] = tt;
        });
      }
      put("projects", Object.assign({}, proj, { pk: x }));
      // P3: the knobs are NULL JSFX effects at the end of the drum track's chain
      var fxw = C.normFx(PC.withFx(tr.fx, x.fx));
      if (JSON.stringify(fxw) !== JSON.stringify(tr.fx || [])) { put("tracks", Object.assign({}, tr, { fx: fxw })); tr = C.find(data, "tracks", tr.id); }
      pocketClips(tr, PC.clips(x, proj.bpm));
      if (cgt) {
        var keep = {};
        (x.cg.x || []).forEach(function (l) { keep[l.toUpperCase()] = 1; });
        if (cgt.tc) pocketClips(cgt.tc, PC.cgClips(x, proj.bpm, "c").filter(function (q) { return q.n.length || keep[q.pk]; }), keep);
        if (cgt.tb) pocketClips(cgt.tb, PC.cgClips(x, proj.bpm, "b").filter(function (q) { return q.n.length || keep[q.pk]; }), keep);
        if (cgt.tl) pocketClips(cgt.tl, PC.cgClips(x, proj.bpm, "l").filter(function (q) { return q.n.length; }));
      }
      if (mt) pocketTakeClips(mt, PC.takeClips(x, proj.bpm, function (sid) { var src = C.find(data, "sources", sid); return src ? src.dur : 0; }).filter(function (q) { return C.find(data, "sources", q.s); }));
      if (kt) pocketClips(kt, PC.keyClips(x, proj.bpm).filter(function (q) { return q.n.length; }));
    }, opts);
  }
  // P5: what the full Studio changed in Pocket's clips comes back into pk before Pocket shows it,
  // so a tap in Pocket never writes over an edit made in the piano roll
  function pocketReadBack() {
    var PC = window.StudioPocketCore, x = proj && PC && PC.norm(proj.pk);
    if (!x) return;
    var y = JSON.parse(JSON.stringify(x)), seen = {}, changed = false;
    var back = function (tid, mine, read, put, skip) {
      var tr = C.find(data, "tracks", tid);
      if (!tr || tr.p !== proj.id) return;
      C.allClipsOfTrack(data, tid).filter(function (c) { return C.isMidi(c) && c.pk; }).sort(function (a, b) { return a.at - b.at; }).forEach(function (c) {
        var l = c.pk, k = tid + l;
        if (seen[k] || PC.LETTERS.indexOf(l) < 0 || (skip && skip(l))) return;
        seen[k] = 1;
        if (JSON.stringify(c.n) === JSON.stringify(mine(l))) return;
        put(l, read(c.n, PC.lenOf(y, l)));
        changed = true;
      });
    };
    back(x.tr, function (l) { return PC.notes(x, l, proj.bpm); }, function (n, len) { return PC.readBack(n, proj.bpm, len, x.sw); },
      function (l, p) { if (Object.keys(p).length) y.p[l.toLowerCase()] = p; else delete y.p[l.toLowerCase()]; });
    if (x.ky) back(x.ky.tr, function (l) { return PC.keyNotes(x, l, proj.bpm); }, function (n, len) { return PC.readBackKeys(n, proj.bpm, len, x.sw); },
      function (l, a) { if (a.length) y.ky.p[l.toLowerCase()] = a; else delete y.ky.p[l.toLowerCase()]; });
    if (x.cg) {
      // C1: the lead comes back as notes; chords or bass changed there are left as they are (cg.x)
      back(x.cg.tl, function (l) { return PC.cgNotes(x, l, proj.bpm, "l"); }, function (n, len) { return PC.readBackKeys(n, proj.bpm, len, x.sw); },
        function (l, a) { if (a.length) y.cg.l[l.toLowerCase()] = a; else delete y.cg.l[l.toLowerCase()]; });
      var xs = (y.cg.x || []).slice();
      [["tc", "c"], ["tb", "b"]].forEach(function (q) {
        back(x.cg[q[0]], function (l) { return PC.cgNotes(x, l, proj.bpm, q[1]); }, function () { return null; },
          function (l) { if (xs.indexOf(l.toLowerCase()) < 0) xs.push(l.toLowerCase()); },
          function (l) { return xs.indexOf(l.toLowerCase()) >= 0; });
      });
      if (xs.length) y.cg.x = xs;
    }
    if (changed && PC.norm(y)) put("projects", Object.assign({}, proj, { pk: PC.norm(y) }));
  }
  function openPocket() {
    if (Pocket) { Pocket.open(); return; }
    lazyScript("pocketcore.js", "StudioPocketCore").then(function () { return lazyScript("pocket.js", "StudioPocket"); }).then(function (make) {
      if (!Pocket) Pocket = make({
        lang: function () { return LANG; }, setLabel: setLabel, toast: showToast, live: live,
        proj: function () { return proj; }, ensureProject: ensureProject, apply: pocketApply,
        drumTrack: function (kit, name) { var id = null; edit(function () { id = pocketTrack(kit, name); }); return id; },
        keysTrack: function (sound, name) { var id = null; edit(function () { id = pocketKeysTrack(sound, name); }); return id; },
        changesTracks: function () { var ids = null; edit(function () { ids = pocketChangesTracks(); }); return ids; },
        // C1: NULL Changes on the page (no worklet): its script, and the host that runs it
        nullFx: function (id) { return FX ? FX.meta(id) : Promise.reject(new Error("fx")); },
        nullHost: function () { return window.NULLFXHost && window.NULLRT ? { H: window.NULLFXHost, R: window.NULLRT } : null; },
        // P3: renders NULL JSFX effects into buffers in a Web Worker (nullfx/runtime/null-render.js)
        renderer: function () {
          if (pocketRender) return Promise.resolve(pocketRender);
          return lazyScript("nullfx/runtime/null-render.js", "NULLRender").then(function (R) {
            if (!pocketRender) pocketRender = new R.Worker(new URL("nullfx/", location.href).href);
            return pocketRender;
          });
        },
        setKeysSound: function (tid, sound) {
          var tr = C.find(data, "tracks", tid), preset = window.StudioPocketCore.SOUNDS.indexOf(sound) >= 0;
          if (!tr) return;
          var f = preset ? { inst: sound, smp: undefined } : { inst: "piano", smp: sound };
          if (!tr.name || tr.name === t("snd." + tr.inst)) f.name = preset ? t("snd." + sound) : String((SND.find(sound) || {}).name || sound).slice(0, C.MAX_NAME || 40);
          setTrack(tid, f);
        },
        sndName: function (inst) { return t("snd." + inst); },
        drName: function (d) { return t("dr." + d); },
        theory: function () { return lazyScript("theory.js", "StudioTheory"); },
        exportSong: function () { openExport(); },
        readBack: function () { edit(pocketReadBack, { merge: true }); },
        // P4: a take recorded in Pocket becomes a source (on the orOS disk) and the pattern's take
        addTake: function (l, blob, ms) {
          var PC = window.StudioPocketCore;
          if (!fsApi()) { showToast(t("toast.noDisk")); return Promise.resolve(false); }
          if (!ensureProject()) return Promise.resolve(false);
          return blob.arrayBuffer().then(decode).then(function (buf) {
            var ext = /mp4|aac|m4a/.test(blob.type) ? "m4a" : /ogg/.test(blob.type) ? "ogg" : "webm";
            return addSource("Pocket " + l + " take." + ext, ext, blob, buf).then(function (src) {
              var x = PC.norm(proj.pk);
              if (!x) return false;
              // no mic track yet: pocketApply makes it in the same undo step
              pocketApply(PC.setTake(x, x.mt || "tnewmic000", l, src.id, ms));
              return true;
            });
          }).catch(function (e) { showToast(e && e.message === "nodisk" ? t("toast.noDisk") : t("toast.writeFail")); return false; });
        },
        canKeepAudio: function () { return !!fsApi(); },
        noDiskText: function () { return t("toast.noDisk"); },
        takeBuffer: function (sid) {
          if (buffers[sid]) return Promise.resolve(buffers[sid]);
          var src = C.find(data, "sources", sid);
          return src ? loadSource(src).then(function () { return buffers[sid] || null; }) : Promise.resolve(null);
        },
        setKit: function (tid, kit, name) {
          var tr = C.find(data, "tracks", tid);
          if (!tr) return;
          // rename only a track that still carries its kit's name
          var old = tr.smp && SND && SND.find ? SND.find(tr.smp) : null;
          var named = !tr.name || /^kit-/.test(tr.name) || !!(old && (tr.name === old.name || (old.names && tr.name === old.names[LANG])));
          setTrack(tid, Object.assign({ smp: kit, inst: "drums" }, named ? { name: String(name).slice(0, C.MAX_NAME || 40) } : {}));
        },
        setBpm: function (b) { setProject({ bpm: b }, burst("pk-bpm")); },
        audio: audio, resume: resume, output: function () { audio(); return masterGain; },
        undo: undo, burst: burst,
        stopSong: function () { if (playing) stopAll(); },
        playSong: function () { playhead = 0; if (proj) play(0, {}); },
        newSong: newProject, openSongs: openProjects,
        pref: function (k, v) { if (v === undefined) return prefs[k]; prefs[k] = v; savePrefs(); return v; },
        opened: function (on, byUser) {
          if (byUser || on) { prefs.pkOpen = on; savePrefs(); }
          $("pk-btn").classList.toggle("on", on); $("pk-btn").setAttribute("aria-pressed", on ? "true" : "false");
        }
      });
      Pocket.open();
    }, function () { showToast(t("mx.noLoad")); });
  }

  // ---------- Tuning (tune.js, tunedsp.js, STUDIO-DAW D7) ----------
  var SCALE_KEY = { major: "pr.sc.major", minor: "pr.sc.minor", harm: "pr.sc.harm", dorian: "pr.sc.dorian", mixo: "pr.sc.mixo",
                    penta: "pr.sc.penta", mpenta: "pr.sc.mpenta", blues: "pr.sc.blues" };
  var KEY_NOTES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
  function keyName(k) { return KEY_NOTES[k.k] + " " + t(SCALE_KEY[k.s]) + (k.d ? " · " + t("dr." + k.d) : ""); }
  var Tune = null;
  function tuneApi() {
    if (Tune) return Promise.resolve(Tune);
    return lazyScript("tunedsp.js", "StudioTuneDsp").then(function () { return lazyScript("tune.js", "StudioTune"); }).then(function (make) {
      if (Tune) return Tune;
      Tune = make({
        t: t, el: el, showToast: showToast, showDlg: showDlg, hideDlg: hideDlg,
        key: function () { return proj ? proj.key || null : null; },
        scale: function (s) { return window.StudioNotes ? window.StudioNotes.SCALES[s] || null : null; },
        scaleName: function (s) { return t(SCALE_KEY[s]); },
        clip: function (id) { return C.find(data, "clips", id); }, source: function (id) { return C.find(data, "sources", id); },
        clipName: clipName, buffer: tuneBuffer, audio: audio,
        tracks: function () { return tracks().map(function (tr) { return { id: tr.id, name: tr.name }; }); },
        meter: function (id) { var n = trackNodes[id]; return n ? n.meter : null; },
        pref: function (k, v) { if (v === undefined) return prefs[k]; prefs[k] = v; savePrefs(); return v; },
        applyTune: applyTune
      });
      return Tune;
    });
  }
  // the decoded sound of a source (loaded now when it is not yet)
  function tuneBuffer(sid) {
    if (buffers[sid]) return Promise.resolve(buffers[sid]);
    return Promise.resolve(loadProjectAudio()).then(function () { return buffers[sid] || null; });
  }
  function openTune() {
    var c = selectedClip();
    if (!c || C.isMidi(c)) return;
    tuneApi().then(function (T) { T.open(c.id); }, function () { showToast(t("mx.noLoad")); });
  }
  function openTuner(tid) { tuneApi().then(function (T) { T.tuner(tid || ""); }, function () { showToast(t("mx.noLoad")); }); }
  // Apply in the Tune view: the rendered sound becomes a new file next to
  // the original (st: { of, k: "tuned" }, tn: the edits) and the clip plays
  // it; no edits put the original back. One undo step.
  function applyTune(cid, orig, chans, sr, eds) {
    var c = C.find(data, "clips", cid);
    if (!c) return Promise.resolve();
    if (!chans) {
      if (c.s !== orig.id) edit(function () { put("clips", Object.assign({}, c, { s: orig.id })); });
      return Promise.resolve();
    }
    var a = audio();
    if (!a) return Promise.reject(new Error("noaudio"));
    var buf = a.createBuffer(chans.length, chans[0].length, sr);
    chans.forEach(function (x, i) { buf.copyToChannel(x, i); });
    var name = String(orig.name || "").slice(0, 60) + " " + t("tu.suffix"), before = snapshot();
    busy(t("tu.making"));
    return takeBlob(chans, sr).then(function (tk) { return addSource(name, tk.ext, tk.blob, buf); }).then(function (src) {
      busy(null);
      put("sources", C.normSource(Object.assign({}, src, { st: { of: orig.id, k: "tuned" }, tn: eds })));
      var cc = C.find(data, "clips", cid);
      if (cc) put("clips", Object.assign({}, cc, { s: src.id }));
      undoStack.push(before); redoStack = [];
      changed();
      showToast(t("tu.done"));
    }, function (e) { busy(null); showToast(e && e.message === "nodisk" ? t("toast.noDisk") : t("tu.fail")); throw e; });
  }
  // The key dialog: the key and scale, found from the song, the tuner
  // ---------- STUDIO-DAW D10: tempo changes, regions, stems ----------
  // Tempo changes are project.tm ([{ t, bpm, sig? }], the first at 0 is the
  // song's own tempo); regions project.rg ([{ a, b, n }]).
  function tmList() { return proj && proj.tm ? proj.tm.slice() : [{ t: 0, bpm: proj ? proj.bpm : 120 }]; }
  function setTempos(list) {
    var first = list[0];
    setProject(list.length > 1 ? { tm: list, bpm: first.bpm } : { tm: undefined, bpm: first.bpm });
    renderTempoDlg(); renderTransport();
  }
  function openTempo() {
    if (!ensureProject()) return;
    $("tc-status").textContent = "";
    renderTempoDlg();
    showDlg("tc-dlg");
  }
  function renderTempoDlg() {
    if (!proj) return;
    var ul = $("tc-list"), map = tmap(), list = tmList();
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    list.forEach(function (q, i) {
      var li = el("li", "tm-item"), bb = C.barBeatAt(map, q.t);
      li.appendChild(el("span", "tm-when", i ? t("tc.row", { n: bb.bar + (bb.beat > 1 ? "." + bb.beat : ""), t: C.fmtTime(q.t) }) : t("tc.start")));
      var bi = el("input", "tm-bpm");
      bi.type = "number"; bi.min = String(C.MIN_BPM); bi.max = String(C.MAX_BPM); bi.step = "0.01"; bi.inputMode = "decimal";
      bi.value = String(q.bpm); setLabel(bi, t("f.bpm"));
      bi.addEventListener("change", function () {
        var v = parseFloat(bi.value);
        if (!isFinite(v)) { bi.value = String(q.bpm); return; }
        var l = tmList(); l[i] = Object.assign({}, l[i], { bpm: Math.max(C.MIN_BPM, Math.min(C.MAX_BPM, v)) });
        setTempos(l);
      });
      li.appendChild(bi);
      li.appendChild(el("span", "unit", "BPM"));
      if (i) {
        var ss = el("select", "tm-sig");
        C.SIGS.forEach(function (n) { var o = el("option", "", t("sig.n", { n: n })); o.value = String(n); ss.appendChild(o); });
        ss.value = String(C.segAt(map, q.t).sig); setLabel(ss, t("f.sig"));
        ss.addEventListener("change", function () { var l = tmList(); l[i] = Object.assign({}, l[i], { sig: parseInt(ss.value, 10) }); setTempos(l); });
        li.appendChild(ss);
        li.appendChild(iconBtn("close", t("tc.rm"), function () { var l = tmList(); l.splice(i, 1); setTempos(l); }));
      }
      ul.appendChild(li);
    });
    renderRegions();
  }
  // a change at the bar the playhead is in (a change between bars moves the bar lines after it)
  function addTempo() {
    if (!ensureProject()) return;
    var at = barFloor(playing ? position() : playhead), l = tmList();
    if (at <= 0 || l.some(function (q) { return Math.abs(q.t - at) < 1e-3; })) { $("tc-status").textContent = t("tc.dup"); return; }
    if (l.length >= C.MAX_TEMPOS) { $("tc-status").textContent = t("tc.max", { n: C.MAX_TEMPOS }); return; }
    var g = C.segAt(tmap(), at);
    l.push({ t: Math.round(at * 1e6) / 1e6, bpm: g.bpm });
    l.sort(function (x, y) { return x.t - y.t; });
    $("tc-status").textContent = "";
    setTempos(l);
  }
  function setRegions(list) { setProject({ rg: list }); renderRegions(); renderRuler(); }
  function renderRegions() {
    var ul = $("rg-list"), list = proj && proj.rg ? proj.rg : [];
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    $("rg-empty").hidden = !!list.length;
    list.forEach(function (q, i) {
      var li = el("li", "tm-item"), ni = el("input", "rg-name");
      ni.type = "text"; ni.maxLength = 80; ni.value = q.n; ni.placeholder = t("rg.def", { n: i + 1 }); setLabel(ni, t("rg.name"));
      ni.addEventListener("change", function () { var l = proj.rg.slice(); l[i] = Object.assign({}, l[i], { n: ni.value.trim() }); setRegions(l); });
      li.appendChild(ni);
      li.appendChild(el("span", "tm-when", C.fmtTime(q.a) + " – " + C.fmtTime(q.b)));
      var lp = el("button", "chip small", t("rg.loop"));
      lp.type = "button"; setLabel(lp, t("rg.loop") + ": " + regionName(q, i));
      lp.addEventListener("click", function () { setProject({ loop: { on: true, a: q.a, b: q.b } }); seek(q.a); });
      li.appendChild(lp);
      var ex = el("button", "chip small", t("rg.export"));
      ex.type = "button"; setLabel(ex, t("rg.export") + " " + regionName(q, i));
      ex.addEventListener("click", function () { hideDlg("tc-dlg"); openExport({ a: q.a, b: q.b, n: regionName(q, i) }); });
      li.appendChild(ex);
      li.appendChild(iconBtn("close", t("rg.rm"), function () { var l = proj.rg.slice(); l.splice(i, 1); setRegions(l); }));
      // E4: the arranger, on the whole song
      var ar = el("div", "ar-row");
      var du = el("button", "chip small", t("ar.dup"));
      du.type = "button"; setLabel(du, t("ar.dup") + ": " + regionName(q, i));
      du.addEventListener("click", function () { arrangeSection({ k: "dup", a: q.a, b: q.b }, regionName(q, i)); });
      ar.appendChild(du);
      var mv = el("select", "ar-move"), m0 = el("option", "", t("ar.moveTo"));
      m0.value = ""; mv.appendChild(m0); setLabel(mv, t("ar.moveTo") + ": " + regionName(q, i));
      C.sectionSlots(list, C.projectEnd(allClips())).forEach(function (sl) {
        if (sl.i === i || (sl.t > q.a + 1e-6 && sl.t < q.b - 1e-6) || Math.abs(sl.t - q.b) < 1e-6) return;
        var o = el("option", "", sl.i < 0 ? t("ar.end") : t("ar.before", { n: regionName(list[sl.i], sl.i) }));
        o.value = String(sl.t); mv.appendChild(o);
      });
      mv.addEventListener("change", function () {
        var to = parseFloat(mv.value);
        if (isFinite(to)) arrangeSection({ k: "move", a: q.a, b: q.b, to: to }, regionName(q, i));
      });
      ar.appendChild(mv);
      var dl = el("button", "chip small danger", t("ar.del"));
      dl.type = "button"; setLabel(dl, t("ar.del") + ": " + regionName(q, i));
      dl.addEventListener("click", function () { arrangeSection({ k: "del", a: q.a, b: q.b }, regionName(q, i)); });
      ar.appendChild(dl);
      li.appendChild(ar);
      ul.appendChild(li);
    });
  }
  // ---------- Arranger (STUDIO-DAW E4) ----------
  // The song as C.arrange sees it: every clip (take lanes too), each
  // track's lanes, tempo changes, regions, markers and the loop.
  // where a dragged section would go: the start of another section or the
  // song's end when near one (12 px), else the grid; never inside itself
  function sectionDrop(d, sec) {
    var at = Math.max(0, sec - d.grab), z = zoom(), best = null;
    C.sectionSlots(proj.rg, C.projectEnd(allClips())).forEach(function (sl) {
      if (Math.abs(sl.t - at) * z <= 12 && (!best || Math.abs(sl.t - at) < Math.abs(best - at))) best = sl.t;
    });
    var to = best != null ? best : snapP(at, prefs.snap);
    if (to > d.q.a + 1e-6 && to < d.q.b - 1e-6) return null;
    if (Math.abs(to - d.q.a) < 1e-6) return null;
    return to;
  }
  function songNow() {
    var lanes = {};
    tracks().forEach(function (tr) { if (tr.auto && tr.auto.length) lanes[tr.id] = tr.auto; });
    return { clips: allClips(), lanes: lanes, tm: proj.tm && proj.tm.length > 1 ? proj.tm : null, rg: proj.rg || [],
             mk: Array.isArray(proj.mk) ? proj.mk.filter(function (m) { return m && isFinite(m.t); }) : [], loop: proj.loop };
  }
  // Duplicate, delete, move or copy a section on every track at once (one undo step)
  function arrangeSection(op, name) {
    if (!proj || playing && recording) return;
    var song = songNow(), next = C.arrange(song, op, newCid);
    if (!next) return;
    if (next.clips.length > C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); return; }
    var was = {}, keep = {};
    song.clips.forEach(function (c) { was[c.id] = JSON.stringify(c); });
    edit(function () {
      next.clips.forEach(function (c) {
        keep[c.id] = true;
        if (was[c.id] === JSON.stringify(c)) return;
        var x = C.normClip(c); if (x) put("clips", x);
      });
      song.clips.forEach(function (c) { if (!keep[c.id]) remove("clips", c.id); });
      Object.keys(next.lanes).forEach(function (tid) {
        var tr = C.find(data, "tracks", tid);
        if (tr) put("tracks", Object.assign({}, tr, { auto: next.lanes[tid] }));
      });
      var fields = { rg: next.rg, loop: next.loop };
      if (song.mk.length) fields.mk = next.mk;
      if (song.tm) {
        fields.tm = next.tm && next.tm.length > 1 ? next.tm : undefined;
        if (next.tm && next.tm.length) { fields.bpm = next.tm[0].bpm; if (next.tm[0].sig) fields.sig = next.tm[0].sig; }
      }
      var np = Object.assign({}, proj, fields);
      if (!fields.tm && song.tm) delete np.tm;
      put("projects", np);
    });
    renderRegions();
    live(t("ar." + op.k + "Done", { n: name }));
  }
  function regionName(q, i) { return q.n || t("rg.def", { n: i + 1 }); }
  // the loop range (or, without one, the four bars from the playhead) becomes a region
  function addRegion() {
    if (!ensureProject()) return;
    var l = proj.rg ? proj.rg.slice() : [], lp = proj.loop, a, b;
    if (l.length >= C.MAX_MARKS) { $("tc-status").textContent = t("tc.max", { n: C.MAX_MARKS }); return; }
    if (lp.b - lp.a >= C.MIN_LEN) { a = lp.a; b = lp.b; }
    else { a = barFloor(playhead); var b4 = C.barLines(tmap(), a, a + 4 * C.barSec(C.MIN_BPM, 7), 1, 5); b = b4.length > 4 ? b4[4].t : a + 4 * barAt(a); }
    if (l.some(function (q) { return Math.abs(q.a - a) < 1e-3 && Math.abs(q.b - b) < 1e-3; })) { $("tc-status").textContent = t("rg.dup"); return; }
    l.push({ a: a, b: b, n: "" });
    $("tc-status").textContent = "";
    setRegions(l);
  }
  // Stems: each picked track (or folder) alone through its folders and the
  // master (or dry: no effects), all over the same range, as WAV files.
  var stemsDry = false;
  function trLabel(tr) { return tr.name || t("track.default", { n: tracks().indexOf(tr) + 1 }); }
  function stemTracks() {
    return tracks().filter(function (tr) { return tr.bus === 1 || !!nxOf(tr) || projClips().some(function (c) { return c.t === tr.id; }); });
  }
  function openSx() {
    if (!proj) return;
    var r = exportRg || C.exportRange(proj, projClips()), ul = $("sx-list");
    $("sx-range").textContent = exportRg ? t("export.region", { n: exportRg.n, a: C.fmtTime(r.a), b: C.fmtTime(r.b) }) : $("export-range").textContent;
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    stemTracks().forEach(function (tr) {
      var li = el("li", "stem-item"), lb = el("label", ""), cb = el("input", "");
      cb.type = "checkbox"; cb.checked = true; cb.value = tr.id;
      lb.appendChild(cb); lb.appendChild(document.createTextNode(" " + trLabel(tr) + (tr.bus === 1 ? " · " + t("track.folder") : "")));
      li.appendChild(lb); ul.appendChild(li);
    });
    radioChips($("sx-fx"), ["fx", "dry"], stemsDry ? "dry" : "fx", function (v) { return t("st." + v); }, function (v) { stemsDry = v === "dry"; openSx(); });
    $("sx-fmt").textContent = t("st.fmt", { bits: prefs.bits, rate: prefs.rate / 1000 });
    $("sx-status").textContent = "";
    $("sx-go").disabled = false;
    if (!$("sx-dlg").open) showDlg("sx-dlg");
  }
  // → Promise<[{ name, blob }]>; progress(i, n) before each stem
  function makeStems(ids, r, dry, title, progress) {
    var rate = prefs.rate, out = [], n = ids.length, w = String(n).length < 2 ? 2 : String(n).length;
    if (mixLong(r, rate)) return Promise.reject(new Error("long"));
    return ids.reduce(function (p, id, k) {
      return p.then(function () {
        var tr = C.find(data, "tracks", id);
        if (!tr) return;
        if (progress) progress(k + 1, n);
        return renderMix(r, rate, id, dry).then(function (chans) {
          var num = ("000" + (k + 1)).slice(-w);
          out.push({ name: C.fileName(num + " " + trLabel(tr) + (dry ? " (dry)" : ""), "wav"),
                     blob: new Blob([C.wavBytes(chans, rate, prefs.bits)], { type: "audio/wav" }), title: title });
        });
      });
    }, Promise.resolve()).then(function () { return out; });
  }
  function stemsStamp() {
    var d = new Date(), p2 = function (x) { return (x < 10 ? "0" : "") + x; };
    return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + p2(d.getHours()) + "-" + p2(d.getMinutes());
  }
  function goStems() {
    var ids = [].map.call($("sx-list").querySelectorAll("input:checked"), function (x) { return x.value; });
    if (!ids.length) { $("sx-status").textContent = t("st.none"); return; }
    var clips = projClips(), r = exportRg ? { a: exportRg.a, b: exportRg.b } : C.exportRange(proj, clips);
    if (r.b - r.a < C.MIN_LEN) { $("sx-status").textContent = t("export.empty"); return; }
    if (clips.some(function (c) { return !C.isMidi(c) && C.clipEnd(c) > r.a && c.at < r.b && !buffers[c.s]; })) { showToast(t("toast.missing")); return; }
    var title = (proj.name || t("proj.untitled")) + (exportRg ? " " + exportRg.n : ""), fs = fsApi();
    $("sx-go").disabled = true;
    makeStems(ids, r, stemsDry, title, function (i, n) { $("sx-status").textContent = t("st.busy", { i: i, n: n }); }).then(function (files) {
      if (!fs) { files.forEach(function (f) { saveBlob(f.blob, f.name, "audio/wav", "WAV", ".wav"); }); return null; }
      var dir = "/internal/Studio/Stems/" + C.fileName(title + " " + stemsStamp(), "x").replace(/\.x$/, "");
      return files.reduce(function (p, f) { return p.then(function () { return fs.writeBlob(dir + "/" + f.name, f.blob); }); }, Promise.resolve())
        .then(function () { return { dir: dir, n: files.length }; });
    }).then(function (res) {
      $("sx-go").disabled = false;
      $("sx-status").textContent = res ? t("st.done", { n: res.n, path: res.dir.replace(/^\/internal\//, "") }) : "";
    }, function (e) {
      $("sx-go").disabled = false;
      $("sx-status").textContent = e && e.message === "long" ? t("st.long") : t("toast.exportFail");
    });
  }
  // ---------- R6: the render queue ----------
  // Export and Stems can add their job (what, range and format as they are
  // now) instead of rendering it; Render all renders every job unattended,
  // song by song, into /internal/Studio/Renders (stems into Stems), and
  // reopens the song that was open. The queue stays on this device.
  var RQ_KEY = "oros-studio-rq", rqBusy = null;
  function rqList() { try { return C.normQueue(JSON.parse(localStorage.getItem(RQ_KEY) || "[]")); } catch (e) { return []; } }
  function rqKeep(list) { try { if (list.length) localStorage.setItem(RQ_KEY, JSON.stringify(list)); else localStorage.removeItem(RQ_KEY); } catch (e) {} renderRqBtn(); }
  function rqAdd(job) {
    var list = rqList();
    if (list.length >= C.MAX_RQ) { showToast(t("rq.full", { n: C.MAX_RQ })); return; }
    job.id = "q" + C.newId("x", Math.random).slice(1, 11).toLowerCase().replace(/[^a-z0-9]/g, "0");
    job.p = proj.id; job.n = proj.name || t("proj.untitled");
    list.push(job);
    rqKeep(C.normQueue(list));
    showToast(t("rq.added", { n: rqList().length }));
  }
  function rqRange(job) {
    var r = exportRg || C.exportRange(proj, projClips());
    job.a = r.a; job.b = r.b;
    job.w = exportRg ? "region" : proj.loop.on ? "loop" : "all";
    if (exportRg) job.rn = exportRg.n || "";
    return job;
  }
  function rqAddMix() {
    if (!proj) return;
    var fmt = prefs.fmt === "opus" && opusOk === false ? "wav" : prefs.fmt;
    rqAdd(rqRange({ k: "mix", fmt: fmt, bits: prefs.bits, rate: prefs.rate, kbps: prefs.kbps, okbps: prefs.okbps }));
  }
  function rqAddStems() {
    if (!proj) return;
    var ids = [].map.call($("sx-list").querySelectorAll("input:checked"), function (x) { return x.value; });
    if (!ids.length) { $("sx-status").textContent = t("st.none"); return; }
    rqAdd(rqRange({ k: "stems", t: ids, dry: stemsDry, fmt: "wav", bits: prefs.bits, rate: prefs.rate }));
  }
  function rqLabel(j) {
    var what = j.w === "region" ? t("rq.region", { n: j.rn || "" }) : t(j.w === "loop" ? "rq.loop" : "rq.all");
    var fmt = j.k === "stems" ? t("rq.stems", { n: j.t.length }) + (j.dry ? " · " + t("st.dry") : "") : t("fmt." + j.fmt);
    return (j.n || t("proj.untitled")) + " · " + what + " (" + C.fmtTime(j.a) + "–" + C.fmtTime(j.b) + ") · " + fmt;
  }
  function renderRqBtn() {
    var n = rqList().length, b = $("export-rq-open");
    if (b) { b.textContent = t("rq.open", { n: n }); b.hidden = !n; }
  }
  function openRq() {
    hideDlg("export-dlg");
    renderRq();
    if (!$("rq-dlg").open) showDlg("rq-dlg");
  }
  function renderRq() {
    var ul = $("rq-list"), list = rqList();
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    list.forEach(function (j) {
      var li = el("li", "rq-item" + (j.err ? " err" : "")), lb = el("span", "rq-name", rqLabel(j) + (j.err ? " · " + t("rq.failed") : ""));
      var x = el("button", "chip small", t("rq.remove"));
      x.type = "button"; x.disabled = !!rqBusy;
      x.setAttribute("aria-label", t("rq.remove") + ": " + rqLabel(j));
      x.addEventListener("click", function () { rqKeep(rqList().filter(function (q) { return q.id !== j.id; })); renderRq(); });
      li.appendChild(lb); li.appendChild(x); ul.appendChild(li);
    });
    $("rq-none").hidden = list.length > 0;
    $("rq-go").hidden = !!rqBusy; $("rq-stop").hidden = !rqBusy;
    $("rq-go").disabled = !list.length; $("rq-clear").disabled = !list.length || !!rqBusy;
  }
  // opens a song and waits for its audio → Promise<true when every clip's sound is there>
  function rqOpen(pid) {
    var p = C.find(data, "projects", pid);
    if (!p) return Promise.resolve(false);
    if (!proj || proj.id !== pid) openProject(p);
    return Promise.resolve(loadProjectAudio()).then(function () {
      return new Promise(function (ok) {
        var tries = 0;
        (function go() {
          var miss = projClips().some(function (c) { return !C.isMidi(c) && !buffers[c.s] && state[c.s] !== "missing" && state[c.s] !== "bad"; });
          if (miss && tries++ < 120) { setTimeout(go, 500); return; }
          ok(!projClips().some(function (c) { return !C.isMidi(c) && !buffers[c.s]; }));
        })();
      });
    });
  }
  function rqWrite(dir, files) {
    var fs = fsApi();
    if (!fs) { files.forEach(function (f) { saveBlob(f.blob, f.name, f.blob.type, "", "." + f.name.split(".").pop()); }); return Promise.resolve(); }
    return files.reduce(function (p, f) { return p.then(function () { return fs.writeBlob(dir + "/" + f.name, f.blob); }); }, Promise.resolve());
  }
  function rqJob(j) {
    var keep = { fmt: prefs.fmt, bits: prefs.bits, rate: prefs.rate, kbps: prefs.kbps, okbps: prefs.okbps };
    var back = function (x) { Object.assign(prefs, keep); return x; };
    Object.assign(prefs, { fmt: j.fmt, bits: j.bits, rate: j.rate, kbps: j.kbps, okbps: j.okbps });
    var rg = { a: j.a, b: j.b, n: j.w === "region" ? j.rn || "" : "" }, title = (proj.name || t("proj.untitled")) + (rg.n ? " " + rg.n : j.w === "loop" ? " " + t("rq.loop") : "");
    var stamp = stemsStamp() + "-" + ("0" + new Date().getSeconds()).slice(-2);   // a later render never overwrites one
    if (j.k === "stems") {
      var ids = j.t.filter(function (id) { return C.find(data, "tracks", id); });
      if (!ids.length) return Promise.reject(back(new Error("tracks")));
      return makeStems(ids, rg, !!j.dry, title, null).then(function (files) {
        back();
        return rqWrite("/internal/Studio/Stems/" + C.fileName(title + " " + stamp, "x").replace(/\.x$/, ""), files);
      }, function (e) { throw back(e); });
    }
    return new Promise(function (ok, no) {
      doExport("capture", j.fmt, function (f) { back(); if (!f) { no(new Error("render")); return; } var ext = f.name.split(".").pop(); rqWrite("/internal/Studio/Renders", [{ name: C.fileName(title + " " + stamp, ext), blob: f.blob }]).then(ok, no); }, rg);
    });
  }
  function runRq() {
    if (rqBusy) return;
    var list = C.queueOrder(rqList()), was = proj ? proj.id : "", run = rqBusy = { stop: false }, done = 0, bad = 0;
    if (!list.length) return;
    stopAll();
    renderRq();
    var say = function (s) { $("rq-status").textContent = s; };
    list.reduce(function (p, j, i) {
      return p.then(function () {
        if (run.stop) return;
        say(t("rq.busy", { i: i + 1, n: list.length, name: rqLabel(j) }));
        return rqOpen(j.p).then(function (ready) {
          if (!ready) throw new Error("missing");
          return rqJob(j);
        }).then(function () {
          done++;
          rqKeep(rqList().filter(function (q) { return q.id !== j.id; }));
        }, function () {
          bad++;
          rqKeep(rqList().map(function (q) { return q.id === j.id ? Object.assign({}, q, { err: true }) : q; }));
        }).then(function () { if ($("rq-dlg").open) renderRq(); });
      });
    }, Promise.resolve()).then(function () {
      rqBusy = null;
      if (was && (!proj || proj.id !== was) && C.find(data, "projects", was)) openProject(C.find(data, "projects", was));
      say(run.stop ? t("rq.stopped", { n: done }) : bad ? t("rq.doneBad", { n: done, m: bad }) : t("rq.done", { n: done }));
      if ($("rq-dlg").open) renderRq();
    });
  }
  function openKey() {
    if (!ensureProject()) return;
    var ks = $("key-k"), ss = $("key-s");
    if (!ks.options.length) {
      KEY_NOTES.forEach(function (n, i) { var o = el("option", "", n); o.value = String(i); ks.appendChild(o); });
      var none = el("option", "", t("tu.noKeyShort")); none.value = ""; ss.appendChild(none);
      C.KEY_SCALES.forEach(function (x) { var o = el("option", "", t(SCALE_KEY[x])); o.value = x; ss.appendChild(o); });
      var ds = $("key-d"), dn = el("option", "", t("tu.noDromos")); dn.value = ""; ds.appendChild(dn);     // TH-2
      C.DROMOI.forEach(function (x) { var o = el("option", "", t("dr." + x)); o.value = x; ds.appendChild(o); });
    }
    renderKey();
    $("key-status").textContent = "";
    showDlg("key-dlg");
  }
  function renderKey() {
    var k = proj && proj.key;
    $("key-k").value = String(k ? k.k : 0);
    $("key-s").value = k ? k.s : "";
    $("key-k").disabled = !k;
    $("key-d").value = k && k.d ? k.d : ""; $("key-d").disabled = !k;
  }
  function setKeyFromDlg() {
    var s = $("key-s").value, k = parseInt($("key-k").value, 10) || 0, d = $("key-d").value;
    setProject({ key: s ? (d ? { k: k, s: s, d: d } : { k: k, s: s }) : undefined });
    renderKey(); renderTransport();
  }
  // the key of the whole song (its first 10 minutes): the mix at 22.05 kHz, its chroma, the best profile
  function detectKey() {
    var end = Math.min(songLen(), 600);
    if (end < 2) { $("key-status").textContent = t("tu.short"); return; }
    $("key-detect").disabled = true;
    $("key-status").textContent = t("tu.finding");
    var pid = proj.id;
    renderMix({ a: 0, b: end }, 22050).then(function (ch) {
      var mono = new Float32Array(ch[0].length);
      for (var i = 0; i < mono.length; i++) mono[i] = 0.5 * (ch[0][i] + ch[1][i]);
      return tuneApi().then(function (T) { return T.key(mono, 22050); });
    }).then(function (k) {
      $("key-detect").disabled = false;
      if (!proj || proj.id !== pid) return;
      if (!k) { $("key-status").textContent = t("tu.noFound"); return; }
      setProject({ key: { k: k.k, s: k.s } });
      renderKey(); renderTransport();
      $("key-status").textContent = t(k.r >= 0.6 ? "tu.found" : "tu.foundWeak", { key: keyName(k) });
    }, function () { $("key-detect").disabled = false; $("key-status").textContent = t("tu.fail"); });
  }
  // a Pitch Correction at the top of the track's audio effects, on the project's key
  function addPitchCorrection(tid) {
    var tr = C.find(data, "tracks", tid);
    if (!tr) return;
    if (isInst(tr)) { showToast(t("tu.pcAudio")); return; }
    if (addFxTo(tid, "pitch_correction")) { if (!proj.key) showToast(t("tu.pcNoKey")); FX.open(tid); }
  }

  // ---------- The effects browser (fxbrowser.js, STUDIO-DAW D3) ----------
  var FxB = null;
  function chainName(key) {
    if (key === "master") return t("f.master");
    if (/^kc/.test(key)) { var c = C.find(data, "clips", key.slice(1)); return c ? clipName(c) : ""; }
    var tr = C.find(data, "tracks", key);
    return tr ? tr.name : "";
  }
  // an effect dropped or picked: onto a track, a clip (take FX) or the master
  function addFxTo(key, id) {
    if (!proj || !id) return false;
    var tr = /^t/.test(key) ? C.find(data, "tracks", key) : null, c = /^kc/.test(key) ? C.find(data, "clips", key.slice(1)) : null;
    if (key !== "master" && !tr && !c) return false;
    if (c && C.isMidi(c)) { showToast(t("fxb.noMidiClip")); return false; }
    if (FX.isMidiFx(id) && !(tr && isInst(tr))) { showToast(t("fxb.midiOnly")); return false; }
    if (FX.chainOf(key).length >= FX.maxOf(key)) { showToast(t("fx.max", { n: FX.maxOf(key) })); return false; }
    var u = FX.addTo(key, id);
    if (!u) return false;
    showToast(t("fxb.added", { fx: FX.nameOf(id), to: chainName(key) }));
    return true;
  }
  function toggleFxBrowser() {
    if (!ensureProject()) return;
    if (FxB) { FxB.toggle(); return; }
    lazyScript("fxbrowser.js", "StudioFxBrowser").then(function (make) {
      if (FxB) return;
      FxB = make({
        t: t, el: el, setLabel: setLabel, showToast: showToast,
        catalog: function () { return FX.catalog(); }, loadCatalog: function () { return FX.loadCatalog(); },
        cats: function () { return FX.cats(true); }, catName: function (c) { return FX.catName(c); },
        add: addFxTo, selTrack: function () { return selTrack; },
        pref: function (k, v) { if (v === undefined) return prefs[k]; prefs[k] = v; savePrefs(); return v; },
        pressed: function (on) { $("fxb-btn").classList.toggle("on", on); $("fxb-btn").setAttribute("aria-pressed", on ? "true" : "false"); },
        layout: function () { if (proj) renderLanes(); }
      });
      FxB.toggle();
    }, function () { showToast(t("mx.noLoad")); });
  }

  // Add a track: audio, or an instrument track with one of the instruments
  function openAddTrack() {
    if (proj && tracks().length >= C.MAX_TRACKS) { showToast(t("toast.maxTracks", { n: C.MAX_TRACKS })); return; }
    var host = $("add-insts");
    host.innerHTML = "";
    M.ORDER.forEach(function (id) {
      var b = el("button", "chip", t("snd." + id));
      b.type = "button";
      b.addEventListener("click", function () { hideDlg("add-dlg"); edit(function () { addTrack(null, id); }); });
      host.appendChild(b);
    });
    // the NULL JSFX instruments (once the list of effects is in)
    var nx = function () {
      FX.instruments().forEach(function (e) {
        if (host.querySelector('[data-nx="' + e.id + '"]')) return;
        var b = el("button", "chip", "NULL " + e.name);
        b.type = "button";
        b.setAttribute("data-nx", e.id);
        b.addEventListener("click", function () {
          hideDlg("add-dlg");
          edit(function () {
            var tr = addTrack("NULL " + e.name, nxKind(e.id));
            if (tr) put("tracks", Object.assign({}, tr, { fx: FX.withInstrument(tr.fx, e.id) }));
          });
        });
        host.appendChild(b);
      });
    };
    nx();
    FX.loadCatalog().then(nx, function () {});
    renderAddTpls();                                                             // E6
    showDlg("add-dlg");
  }
  function renderTrackDlgIfOpen() { if ($("track-dlg").open) renderTrackDlg(); }

  // ---------- 9. Import, export ----------
  function dialogHost() {
    try { return window.orosDialog || (window.parent && window.parent.orosDialog) || null; }
    catch (e) { return window.orosDialog || null; }
  }
  // Standalone fallback only (no shell): a one-shot file input.
  function localPickFiles(accept) {
    return new Promise(function (res) {
      var inp = document.createElement("input");
      inp.type = "file"; inp.accept = accept; inp.multiple = true;
      inp.addEventListener("change", function () { res(inp.files ? [].slice.call(inp.files) : null); });
      inp.addEventListener("cancel", function () { res(null); });
      inp.click();
    });
  }
  function pickAudio() {
    var dlg = dialogHost(), accept = "audio/*,.wav,.mp3,.ogg,.oga,.opus,.flac,.m4a,.aac,.webm,.mid,.midi,.musicxml,.mxl,.xml,.orosstudio,.rpp";
    var p = dlg && typeof dlg.openFiles === "function" ? dlg.openFiles(accept) : localPickFiles(accept);
    Promise.resolve(p).then(function (files) { if (files && files.length) routeFiles(files); });
  }
  // audio files become clips on audio tracks, .mid files on instrument tracks (importMidi)
  // lics: licence cards by index (free sounds), optional
  function importFiles(files, lics) {
    if (!fsApi() && files.some(function (f) { return !isMidiFile(f) && !isScoreFile(f); })) { showToast(t("toast.noDisk")); return Promise.resolve(); }
    if (!ensureProject()) return Promise.resolve();
    var before = snapshot(), any = false;
    return files.reduce(function (p, f, fi) {
      return p.then(function () {
        if (f.size > MAX_FILE) { showToast(t("toast.tooBig", { name: f.name })); return; }
        if (allClips().length >= C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); return; }
        if (isMidiFile(f)) return importMidi(f).then(function (ok) { if (ok) any = true; });
        if (isScoreFile(f)) return importScore(f).then(function (ok) { if (ok) any = true; });
        busy(t("busy.import", { name: f.name }));
        return f.arrayBuffer().then(decode).then(function (buf) {
          var tr = C.find(data, "tracks", selTrack);
          if (tr && isInst(tr)) tr = null;                       // audio goes on an audio track
          if (!tr || tr.p !== proj.id || (files.length > 1 && clipsOf(tr.id).length)) {
            tr = tracks().length < C.MAX_TRACKS ? addTrack(C.clipLine(f.name.replace(/\.[^.]+$/, ""), C.MAX_NAME)) : tr;
          }
          if (!tr) { showToast(t("toast.maxTracks", { n: C.MAX_TRACKS })); return; }
          return addSource(f.name, C.extOf(f.name, f.type), f, buf, lics && lics[fi]).then(function (src) {
            put("clips", C.normClip({ id: C.newId("c", Math.random), m: 0, p: proj.id, t: tr.id, s: src.id, at: playhead, off: 0, len: buf.duration }));
            any = true;
            showToast(t("toast.imported", { name: f.name }));
          });
        }, function () { showToast(t("toast.badFile", { name: f.name })); });
      });
    }, Promise.resolve()).catch(function (e) {
      showToast(e && e.message === "nodisk" ? t("toast.noDisk") : t("toast.writeFail"));
    }).then(function () {
      busy(null);
      if (any) { undoStack.push(before); redoStack = []; changed(); }
      else renderAll();
    });
  }

  var E = window.StudioEncode;
  var opusOk = null;               // null: not asked yet
  // D10: rg { a, b, n } exports that region (a region's Export…); the
  // Export button passes its click event, so the loop or the song again.
  var exportRg = null;
  function openExport(rg) {
    exportRg = rg && isFinite(rg.a) && isFinite(rg.b) ? rg : null;
    // a NULL instrument's own pattern plays without clips: the loop is the song then
    var seq = proj && proj.loop.on && tracks().some(function (tr) { return !!nxOf(tr); });
    if (!proj || !(allClips().length || seq)) { showToast(t("export.empty")); return; }
    var r = exportRg || C.exportRange(proj, projClips());
    $("export-range").textContent = exportRg ? t("export.region", { n: exportRg.n, a: C.fmtTime(r.a), b: C.fmtTime(r.b) })
      : t(proj.loop.on ? "export.loop" : "export.all", { a: C.fmtTime(r.a), b: C.fmtTime(r.b) });
    $("export-status").textContent = "";
    exportBusy(false);
    $("export-music").hidden = !musicFs() || !shellHas();
    $("export-lyrics").hidden = !musicFs() || !shellHas();
    $("export-ring").hidden = !shellHas();
    $("export-send").hidden = !musicFs() || !sendApi();
    renderExportChips();
    renderRqBtn();
    renderCredits();
    showDlg("export-dlg");
    if (opusOk === null) E.opusSupported().then(function (ok) { opusOk = ok; if ($("export-dlg").open) renderExportChips(); });
  }
  function renderExportChips() {
    var fmt = prefs.fmt === "opus" && opusOk === false ? "wav" : prefs.fmt;
    radioChips($("export-fmt"), ["wav", "flac", "mp3", "opus"], fmt, function (v) { return t("fmt." + v); }, function (v) { prefs.fmt = v; savePrefs(); renderExportChips(); });
    var opusChip = $("export-fmt").querySelectorAll("button")[3];
    if (opusChip && opusOk === false) { opusChip.disabled = true; opusChip.setAttribute("aria-disabled", "true"); }
    radioChips($("export-bits"), [16, 24], prefs.bits, function (v) { return t("bits." + v); }, function (v) { prefs.bits = v; savePrefs(); renderExportChips(); });
    radioChips($("export-rate"), [44100, 48000], prefs.rate, function (v) { return t("rate." + v); }, function (v) { prefs.rate = v; savePrefs(); renderExportChips(); });
    var kb = fmt === "opus" ? [96, 128, 160, 256] : [64, 96, 112, 128, 192, 320], cur = fmt === "opus" ? prefs.okbps : prefs.kbps;
    radioChips($("export-kbps"), kb, cur, function (v) { return t("kbps", { n: v }); }, function (v) {
      if (fmt === "opus") prefs.okbps = v; else prefs.kbps = v;
      savePrefs(); renderExportChips();
    });
    $("export-bits-sec").hidden = fmt !== "wav" && fmt !== "flac";
    $("export-kbps-sec").hidden = fmt === "wav" || fmt === "flac";
    $("export-rate-sec").hidden = fmt === "opus";
    $("export-note").textContent = opusOk === false && prefs.fmt === "opus" ? t("export.noOpus") : fmt === "opus" ? t("export.opusRate") : fmt === "mp3" ? t("export.mp3Hint") : fmt === "flac" ? t("export.flacHint") : "";
  }
  // ---------- 9a. Where the sounds come from (source.lic) ----------
  var licSrc = null;               // id of the source the dialog edits
  function licName(k) { return k ? t("lic." + k) : t("lic.none"); }
  function openLic() {
    var c = selClip ? C.find(data, "clips", selClip) : null, src = c && !C.isMidi(c) ? sourceOf(c.s) : null;
    if (!src) return;
    licSrc = src.id;
    var l = src.lic || {}, sel = $("lic-k");
    sel.innerHTML = "";
    [""].concat(C.LICENCES).forEach(function (k) { var o = el("option", "", licName(k)); o.value = k; sel.appendChild(o); });
    sel.value = l.k || "";
    $("lic-name").value = l.title || src.name.replace(/\.[a-z0-9]{1,5}$/i, "");
    $("lic-by").value = l.by || "";
    $("lic-url").value = l.url || "";
    $("lic-err").textContent = "";
    showDlg("lic-dlg");
  }
  function saveLic() {
    var src = licSrc ? sourceOf(licSrc) : null;
    if (!src) { hideDlg("lic-dlg"); return; }
    var url = $("lic-url").value.trim();
    if (url && !/^https?:\/\//i.test(url)) { $("lic-err").textContent = t("lic.badUrl"); return; }
    var k = $("lic-k").value, lic = k ? C.normLic({ k: k, by: $("lic-by").value, title: $("lic-name").value, url: url }) : null;
    var next = Object.assign({}, src);
    delete next.lic;
    if (lic) next.lic = lic;
    hideDlg("lic-dlg");
    if (JSON.stringify(next) === JSON.stringify(src)) return;
    edit(function () { put("sources", C.normSource(next)); });
    showToast(t("lic.saved"));
  }
  // The credits text of the open project ("" when no sound has a card).
  function creditsText(list) {
    if (!list.length) return "";
    var lines = [t("cr.head", { name: (proj && proj.name) || t("proj.untitled") })];
    list.forEach(function (x) {
      var parts = [t("cr.line", { title: x.lic.title || x.name })];
      if (x.lic.by) parts.push(t("cr.by", { by: x.lic.by }));
      parts.push(t("cr.lic", { lic: licName(x.lic.k) }));
      lines.push("- " + parts.join(", ") + (x.lic.url ? " " + x.lic.url : ""));
    });
    return lines.join("\n");
  }
  // ---------- 9b. Sample instruments: import an SFZ folder, the list on this device ----------
  var SFZ_MAX_MB = 200, SFZ_MAX_FILES = 2000;
  var SFZ_EXT = /\.(wav|flac|mp3|ogg|oga|m4a)$/i;
  // the import of the files of an <input> (a folder, or picked files) for track `tid`
  function importSfz(fileList, tid) {
    var fs = fsApi();
    if (!fs) { showToast(t("smp.noDisk")); return; }
    var files = Array.prototype.slice.call(fileList || []);
    var rel = function (f) { return String(f.webkitRelativePath || f.name).replace(/\\/g, "/"); };
    var sfzs = files.filter(function (f) { return /\.sfz$/i.test(f.name); }).sort(function (a, b) { return rel(a).length - rel(b).length || rel(a).localeCompare(rel(b)); });
    if (!sfzs.length) { showToast(t("smp.noSfz")); return; }
    var main = sfzs[0], base = rel(main).replace(/[^/]*$/, ""), name = main.name.replace(/\.sfz$/i, "").slice(0, 60);
    // a sample path from the .sfz (relative to its folder) → the picked file, case-insensitively
    var byPath = {};
    files.forEach(function (f) { byPath[rel(f).toLowerCase()] = f; byPath[f.name.toLowerCase()] = byPath[f.name.toLowerCase()] || f; });
    var find = function (p) {
      var full = SFZ.samplePath(base + p);
      return (full && byPath[full.toLowerCase()]) || byPath[String(p).split("/").pop().toLowerCase()] || null;
    };
    live(t("smp.importing", { name: name }));
    main.text().then(function (text) {
      var parsed = SFZ.parse(text), names = SFZ.samples(parsed.regions), rename = {}, out = [], skipped = 0, bytes = 0;
      names.forEach(function (p) {
        var f = find(p);
        if (!f || !SFZ_EXT.test(f.name) || out.length >= SFZ_MAX_FILES) { skipped++; return; }
        var n = "s" + String(out.length + 1).padStart(4, "0") + f.name.match(SFZ_EXT)[0].toLowerCase();
        rename[p] = n; bytes += f.size;
        out.push({ name: n, blob: f });
      });
      var regions = parsed.regions.filter(function (r) { return rename[r.sample]; });
      if (!regions.length) { showToast(t("smp.bad")); return null; }
      if (bytes > SFZ_MAX_MB * 1e6) { showToast(t("smp.tooBig", { mb: SFZ_MAX_MB })); return null; }
      var tr = C.find(data, "tracks", tid), kind = tr ? instOf(tr) : "piano";
      var sfz = SFZ.write(regions, rename, [name + " (imported into orOS Studio from " + main.name + ")"]);
      return SND.save(name, kind, sfz, out).then(function (e) { smpUse(e, tid, out.length, skipped); });
    }).then(null, function () { showToast(t("smp.importFail")); });
  }
  // a new sample instrument plays on track `tid`: the import's own message last
  // (after "ready"), with what was left out
  function smpUse(e, tid, n, skipped) {
    var msg = t("smp.imported", { name: e.name, n: n }) + (skipped ? ". " + t("smp.skipped", { n: skipped }) : "");
    var tr2 = C.find(data, "tracks", tid), f = tr2 ? soundFields(tr2, "sm:" + e.id) : null, a = audio();
    if (f) setTrack(tr2.id, f);
    renderTrackDlgIfOpen();
    if (f && a) loadSmps(a, [e.id], function () { showToast(msg); replayIfPlaying(); syncKb(); }, true);
    else showToast(msg);
  }

  // ---------- 9b'. SoundFonts and instruments from your own sounds (STUDIO-DAW E2) ----------
  // A .sf2 file: pick one of its instruments (presets); it becomes an
  // imported instrument like an SFZ folder (studio/sf2.js writes the
  // .sfz and one WAV per sample). Read whole into memory: up to 512 MB.
  var SF2_MAX_MB = 512, sf2Job = null;
  function importSf2(file, tid) {
    if (!file) return;
    if (!fsApi()) { showToast(t("smp.noDisk")); return; }
    if (file.size > SF2_MAX_MB * 1e6) { showToast(t("smp.tooBig", { mb: SF2_MAX_MB })); return; }
    live(t("smp.importing", { name: file.name }));
    Promise.all([lazyScript("sf2.js", "StudioSf2"), file.arrayBuffer()]).then(function (r) {
      var sf = r[0].parse(r[1]);
      sf2Job = { sf: sf, lib: r[0], tid: tid, file: file.name };
      var sel = $("sf2-preset");
      sel.innerHTML = "";
      sf.presets.forEach(function (p) {
        var o = el("option", "", (p.bank === 128 ? t("sf.kit") + " " : "") + p.prog + " · " + p.name + (p.bank && p.bank !== 128 ? " (" + t("sf.bank", { n: p.bank }) + ")" : ""));
        o.value = String(p.i);
        sel.appendChild(o);
      });
      $("sf2-file-name").textContent = file.name + " · " + t("sf.count", { n: sf.presets.length });
      $("sf2-status").textContent = "";
      $("sf2-go").disabled = false;
      if (sf.presets.length === 1) { goSf2(); return; }
      showDlg("sf2-dlg");
    }).then(null, function (e) { showToast(e && e.message === "notsf2" ? t("sf.notSf2") : t("smp.importFail")); });
  }
  function goSf2() {
    var j = sf2Job;
    if (!j) return;
    var i = +$("sf2-preset").value, p = j.sf.presets.filter(function (x) { return x.i === i; })[0] || j.sf.presets[0];
    var b;
    try { b = j.lib.build(j.sf, p.i); } catch (e) { $("sf2-status").textContent = t("smp.bad"); return; }
    if (!b.files.length) { $("sf2-status").textContent = t("smp.bad"); return; }
    var bytes = b.files.reduce(function (n, f) { return n + f.data.length * 2 + 44; }, 0);
    if (bytes > SFZ_MAX_MB * 1e6) { $("sf2-status").textContent = t("smp.tooBig", { mb: SFZ_MAX_MB }); return; }
    $("sf2-go").disabled = true;
    $("sf2-status").textContent = t("smp.importing", { name: b.name });
    var out = b.files.map(function (f) { return { name: f.name, blob: new Blob([j.lib.wav(f.data, f.rate)], { type: "audio/wav" }) }; });
    var tr = C.find(data, "tracks", j.tid), kind = p.bank === 128 ? "drums" : tr ? instOf(tr) : "piano";
    var name = C.clipLine(b.name + " · " + j.file.replace(/\.sf2$/i, ""), 60);
    SND.save(name, kind, b.sfz.replace(/^\/\/[^\n]*/, "// " + name.replace(/[\r\n]+/g, " ") + " (imported into orOS Studio from " + j.file.replace(/[\r\n]+/g, " ") + ")"), out).then(function (e) {
      hideDlg("sf2-dlg");
      sf2Job = null;
      smpUse(e, j.tid, out.length, b.skipped);
    }, function () { $("sf2-go").disabled = false; $("sf2-status").textContent = t("smp.importFail"); });
  }

  // An instrument from your own sounds: one audio clip plays across the
  // keys from its own pitch (heard with tunedsp's YIN), or two or more
  // clips each on a key of their own from C1 (36) up, as heard in the
  // song (gain and fades baked in). The new instrument goes on a new
  // instrument track; one undo step for the track, the files stay.
  var SMK_MAX_SEC = 60, SMK_MAX = 64, SMK_KEY = 36;
  // ---------- Transients (STUDIO-DAW E5) ----------
  // Transients… on the clip bar: the hits of the picked audio clips
  // (transient.js), shown as lines on the clips; split there, split and
  // move the hits onto the grid, or write them as MIDI drum notes.
  var TR_DRUMS = [[36, "kick"], [38, "snare"], [37, "rim"], [39, "clap"], [42, "hat"], [46, "ohat"], [41, "tom1"], [45, "tom2"], [48, "tom3"], [49, "crash"], [51, "ride"]];
  var trState = null;                 // { ids, hits: { clip id: [{ t, v }] } }
  function trClips() {
    return (selIds().length ? selClips() : [C.find(data, "clips", selClip)]).filter(function (c) { return c && !C.isMidi(c) && buffers[c.s]; })
      .sort(function (a, b) { return a.at - b.at || (a.t < b.t ? -1 : 1); });
  }
  // a clip's hits as project times, inside the clip
  function trHits(TR, c, sens) {
    var buf = buffers[c.s], sr = buf.sampleRate, r = C.clipRate(c), a0 = Math.floor(c.off * sr);
    var n = Math.max(0, Math.min(Math.ceil(c.len * sr * r), buf.length - a0)), chans = [];
    for (var ch = 0; ch < buf.numberOfChannels; ch++) {
      var src = buf.getChannelData(ch), d = new Float32Array(n);
      for (var i = 0; i < n; i++) { var k = c.rv === 1 ? buf.length - 1 - a0 - i : a0 + i; d[i] = k >= 0 && k < src.length ? src[k] : 0; }
      chans.push(d);
    }
    return TR.onsets(TR.mono(chans), sr, { sens: sens }).map(function (h) { return { t: Math.round((c.at + h.i / (sr * r)) * 1e6) / 1e6, v: h.v }; })
      .filter(function (h) { return h.t >= c.at && h.t < C.clipEnd(c) - C.MIN_LEN; });
  }
  function openTransients() {
    var list = trClips();
    if (!list.length) { showToast(t("tx.none")); return; }
    lazyScript("transient.js", "StudioTransient").then(function () {
      var g = $("tx-grid");
      if (!g.options.length) {
        C.GRIDS.forEach(function (k) { var o = el("option", "", t("snap." + k)); o.value = k; g.appendChild(o); });
        TR_DRUMS.forEach(function (d) { var o = el("option", "", t("tx.d." + d[1]) + " (" + d[0] + ")"); o.value = String(d[0]); $("tx-note").appendChild(o); });
      }
      g.value = C.GRIDS.indexOf(prefs.snap) >= 0 ? prefs.snap : "16";
      trState = { ids: list.map(function (c) { return c.id; }), hits: {} };
      showDlg("tx-dlg");
      trDetect();
    }, function () { showToast(t("tx.loadFail")); });
  }
  function trDetect() {
    if (!trState || !window.StudioTransient) return;
    var sens = parseInt($("tx-sens").value, 10) || 3, n = 0;
    $("tx-sens-out").textContent = String(sens);
    $("tx-str-out").textContent = $("tx-str").value + " %";
    trState.hits = {};
    trState.ids.forEach(function (id) {
      var c = C.find(data, "clips", id);
      if (!c || !buffers[c.s]) return;
      trState.hits[id] = trHits(window.StudioTransient, c, sens);
      n += trState.hits[id].length;
    });
    $("tx-found").textContent = t("tx.found", { n: n, c: trState.ids.length });
    trMarks();
  }
  // the hits as thin lines on the clips while the dialog is open
  function trMarks() {
    Array.prototype.forEach.call(document.querySelectorAll(".tx-mark"), function (m) { m.remove(); });
    if (!trState || !$("tx-dlg").open) return;
    var z = zoom();
    Object.keys(trState.hits).forEach(function (id) {
      var cel = document.querySelector('.clip[data-c="' + id + '"]'), c = C.find(data, "clips", id);
      if (!cel || !c) return;
      trState.hits[id].forEach(function (h) { var m = el("span", "tx-mark"); m.style.left = ((h.t - c.at) * z) + "px"; cel.appendChild(m); });
    });
  }
  function trApply(kind) {
    if (!trState) return;
    var list = trState.ids.map(function (id) { return C.find(data, "clips", id); }).filter(function (c) { return c && trState.hits[c.id] && trState.hits[c.id].length; });
    if (!list.length) { $("tx-found").textContent = t("tx.noHits"); return; }
    if (kind === "midi") return trToMidi(list);
    if (kind === "warp") return trWarp(list);
    var more = list.reduce(function (s, c) { return s + trState.hits[c.id].length; }, 0);
    if (allClips().length + more > C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); return; }
    var grid = $("tx-grid").value, str = parseInt($("tx-str").value, 10), map = tmap(), made = 0, keep = [];
    edit(function () {
      list.forEach(function (c) {
        var hits = trState.hits[c.id], cuts = hits.map(function (h) { return h.t; }).filter(function (x) { return x > c.at + C.MIN_LEN; });
        var parts = C.splitAtTimes(c, cuts, newCid);
        if (kind === "quant") {
          var first = hits.length && hits[0].t - c.at < 0.02, src = C.find(data, "sources", c.s);
          // a sliver before a first hit right at the start goes, so that hit can move too
          if (first && parts.length > 1 && parts[0].len < 0.02) { parts.shift(); remove("clips", c.id); }
          parts = C.quantizeSlices(parts.map(function (x, i) { return { c: x, hit: i > 0 || first }; }),
            function (x) { return C.snapAt(map, x, grid); }, str, c.rv === 1 || c.lp === 1 ? 0 : (src && src.dur) || 0);
        }
        parts.forEach(function (x) { var nc = C.normClip(x); if (nc) { put("clips", nc); keep.push(nc.id); } });
        made += parts.length - 1;
      });
    });
    hideDlg("tx-dlg");
    if (keep.length) setSel(keep, keep[0]);
    renderRows(); renderClipbar();
    live(t(kind === "quant" ? "tx.quantDone" : "tx.splitDone", { n: made }));
  }
  // R4: the hits pulled to the grid by stretch markers (no cuts, pitch kept)
  function trWarp(list) {
    var grid = $("tx-grid").value, str = parseInt($("tx-str").value, 10), map = tmap(), n = 0;
    list = unlocked(list);
    edit(function () {
      list.forEach(function (c) {
        var sm = C.smQuantize(c, trState.hits[c.id].map(function (h) { return h.t; }), function (x) { return C.snapAt(map, x, grid); }, str);
        var x = C.normClip(Object.assign({}, c, { sm: sm }));
        if (x) { put("clips", x); n += (x.sm || []).length; }
      });
    });
    hideDlg("tx-dlg");
    renderRows(); renderClipbar();
    live(t("sm.quantDone", { n: n }));
  }
  // one MIDI clip per audio clip on a new drums track under the first one's track
  function trToMidi(list) {
    if (tracks().length >= C.MAX_TRACKS) { showToast(t("toast.maxTracks", { n: C.MAX_TRACKS })); return; }
    var pitch = parseInt($("tx-note").value, 10) || 36, byLevel = $("tx-vel").checked, from = C.find(data, "tracks", list[0].t), nt = null, n = 0;
    edit(function () {
      nt = addTrack(C.clipLine((from ? from.name : "") + " · " + t("tx.midiTrack"), 60), "drums");
      if (!nt) return;
      list.forEach(function (c) {
        var dc = C.drumClip(trState.hits[c.id], pitch, byLevel);
        if (!dc) return;
        var x = C.normClip(Object.assign({ id: newCid(), m: 0, p: proj.id, t: nt.id, off: 0, fi: 0, fo: 0 }, dc));
        if (x) { put("clips", x); n += dc.n.length; }
      });
    });
    if (!nt) return;
    hideDlg("tx-dlg");
    renderRows();
    live(t("tx.midiDone", { n: n, name: nt.name }));
  }

  // ---------- STUDIO-DAW E6: track and project templates, macros ----------
  // Templates and macros are rows of data.tpl (core.js E6): they sync like
  // the songs but are not a part of any song, so they are not a step of
  // its Undo (a delete has its own undo toast).
  function rid(k) { return C.newId(k, Math.random); }
  function tplPut(row) {
    if (!row) { showToast(t("tp.tooBig")); return false; }
    if (!C.find(data, "tpl", row.id) && C.tplList(data).length >= C.MAX_TPL) { showToast(t("tp.max", { n: C.MAX_TPL })); return false; }
    put("tpl", row);
    save();
    renderTplLists();
    return true;
  }
  function tplDel(row) {
    remove("tpl", row.id);
    save();
    renderTplLists();
    undoToast(t("tp.deleted", { n: row.n }), function () { put("tpl", Object.assign({}, row)); save(); renderTplLists(); });
  }
  function tplRename(row) {
    askName(t("mc.rename"), row.n, function (v) { tplPut(Object.assign({}, row, { n: v })); });
  }
  function saveTrackTpl(tid) {
    var tr = C.find(data, "tracks", tid);
    if (!tr) return;
    askName(t("tp.name"), tr.name, function (v) { if (tplPut(C.trackTpl(data, [tid], v, rid("y")))) live(t("tp.saved", { n: v })); });
  }
  function saveProjectTpl() {
    if (!proj) return;
    askName(t("tp.name"), proj.name, function (v) { if (tplPut(C.projectTpl(data, proj.id, v, rid("y")))) live(t("tp.saved", { n: v })); });
  }
  // a track template's tracks at the bottom of the open song, as one step
  function addFromTpl(row) {
    var b = C.tplBody(row);
    if (!b || !ensureProject()) return;
    var trs = tracks();
    if (trs.length + b.tracks.length > C.MAX_TRACKS) { showToast(t("toast.maxTracks", { n: C.MAX_TRACKS })); return; }
    hideDlg("add-dlg");
    edit(function () {
      var made = C.tplInsert(b.tracks, proj.id, trs.length ? trs[trs.length - 1].ord + 1 : 0, rid);
      made.forEach(function (x) { put("tracks", x); });
      if (made.length) selTrack = made[0].id;
    });
    FX.render();
    live(t("tp.added", { n: row.n }));
  }
  function newFromTpl(row) {
    var b = C.tplBody(row);
    if (!b) return;
    var r = C.tplProject(b, row.n, rid);
    if (!r.project) return;
    hideDlg("proj-dlg");
    put("projects", r.project);
    r.tracks.forEach(function (x) { put("tracks", x); });
    save();
    openProject(C.find(data, "projects", r.project.id));
    live(t("tp.made", { n: row.n }));
  }
  function tplChips(host, list, fn) {
    Array.prototype.slice.call(host.querySelectorAll("button")).forEach(function (b) { b.remove(); });
    list.forEach(function (row) {
      var b = el("button", "chip", row.n);
      b.type = "button";
      b.addEventListener("click", function () { fn(row); });
      host.appendChild(b);
    });
  }
  // DEMO-1: three demo songs that ship with Studio (studio/demos/,
  // CC BY-NC-SA 4.0, see demos/LICENCE.txt), each opened like any
  // .orosstudio file: always as a NEW project, never over one.
  var DEMOS = [["trap", "studio-trap.orosstudio"], ["laiko", "studio-laiko.orosstudio"], ["ambient", "studio-ambient.orosstudio"]];
  function renderDemos() {
    var host = $("proj-demos");
    if (!host || host.querySelector("button")) return;
    DEMOS.forEach(function (d) {
      var b = el("button", "chip", t("demo." + d[0]));
      b.type = "button";
      b.setAttribute("data-demo", d[0]);
      b.addEventListener("click", function () { openDemo(d); });
      host.appendChild(b);
    });
  }
  function openDemo(d) {
    var B = bundleApi();
    if (!B || recording) return;
    hideDlg("proj-dlg");
    var name = t("demo." + d[0]);
    busy(t("oros.opening", { name: name, n: 0 }));
    return fetch("demos/" + d[1]).then(function (r) {
      if (!r.ok) throw new Error("demo " + r.status);
      return r.blob();
    }).then(function (b) {
      return B.read(b, { mime: OROS_MIME, big: true }).then(function (r) { return addOros(r, d[1], t("demo.title", { n: name })); }, orosFail(d[1]));
    }, function () { busy(null); showToast(t("demo.fail")); });
  }
  function renderProjTpls() {
    renderDemos();
    var list = C.tplList(data, "project");
    $("proj-tpls").hidden = !list.length;
    tplChips($("proj-tpls"), list, newFromTpl);
    $("tp-sec").hidden = !proj;
  }
  function renderAddTpls() {
    var list = C.tplList(data, "track");
    $("add-tpl-sec").hidden = !list.length;
    tplChips($("add-tpls"), list, addFromTpl);
  }
  // Macros: rows of commands.js commands, run on the open song as one step
  function cmdLoad() {
    return assistLoad().then(function () {
      if (!window.StudioCommands) throw new Error("commands");
      return window.StudioCommands;
    });
  }
  function selTrackIds() {
    if (selTrack && C.find(data, "tracks", selTrack)) return [selTrack];
    var out = [];
    selClips().forEach(function (c) { if (c && out.indexOf(c.t) < 0) out.push(c.t); });
    return out;
  }
  function runMacro(row) {
    var b = C.tplBody(row);
    if (!b || !b.steps.length || !ensureProject()) return;
    cmdLoad().then(function (K) {
      var chk = K.check(C.macroSteps(b.steps, selTrackIds(), selIds()));
      if (!chk.ok) { showToast(t("mc.bad", { e: chk.err })); return; }
      var pid = proj.id, w = K.work(data, pid), was = JSON.stringify(K.snapshot(data, pid)), k = 0, H = window.StudioAssistHost;
      var env = { notes: [], now: Date.now(), newId: rid, fxKnown: H.fxKnown, partName: partName,
        trackName: function (n, inst) { return inst ? t("snd." + inst) : t("track.default", { n: n }); } };
      chk.steps.forEach(function (s) { if (K.CATALOG[s.op].kind === "doc") k += K.apply(w, s, env); });
      if (!k || JSON.stringify(K.snapshot(w.data, pid)) === was) { showToast(t("mc.nothing", { n: row.n })); return; }
      hideDlg("mc-dlg");
      H.set(C.mergeStudio(data, w.data), true);
      undoToast(t("mc.done", { n: row.n, k: k }), undo);
    }, function () { showToast(t("mc.load")); });
  }
  // ---------- STUDIO-DAW D12: compose a part that follows the song ----------
  // compose.js writes the notes; the Studio command `compose` (commands.js)
  // puts them on a new instrument track, so Studio and Gate make the same
  // part. «Another version» takes the last part back and writes it again
  // with the next seed, on the same track; each is one step of Undo.
  var cp = { last: null, seed: 1 };
  function cpOpts(sel, list, say) {
    var keep = sel.value;
    sel.innerHTML = "";
    list.forEach(function (v) { var o = document.createElement("option"); o.value = v; o.textContent = say(v); sel.appendChild(o); });
    if (list.indexOf(keep) >= 0) sel.value = keep;
  }
  function cpStyles() { cpOpts($("cp-style"), window.StudioCompose.STYLES[$("cp-role").value] || [], function (v) { return t("cp.st." + v); }); }
  function partName(role, inst) { return role ? t("cp.role." + role) : t("snd." + inst); }
  function openCompose() {
    if (!ensureProject()) return;
    cmdLoad().then(function () {
      var CP = window.StudioCompose;
      if (!CP || !proj) throw new Error("compose");
      cpOpts($("cp-role"), CP.ROLES, function (v) { return t("cp.role." + v); });
      cpOpts($("cp-reg"), ["", "low", "mid", "high"], function (v) { return t("cp.reg." + (v || "auto")); });
      cpStyles();
      var ab = CP.defaultBars(C, proj, tmap());
      $("cp-from").value = ab[0]; $("cp-to").value = ab[1];
      $("cp-dens-out").textContent = $("cp-dens").value;
      $("cp-said").textContent = "";
      cp.last = null; $("cp-again").disabled = true;
      showDlg("cp-dlg");
    }).catch(function () { showToast(t("cp.load")); });
  }
  function cpRun(again) {
    var K = window.StudioCommands, H = window.StudioAssistHost;
    if (!K || !H || !proj) return;
    var a = clamp(Math.round(+$("cp-from").value || 1), 1, 2000), b = clamp(Math.round(+$("cp-to").value || a), a, a + 255);
    $("cp-from").value = a; $("cp-to").value = b;
    var last = again && cp.last && C.find(data, "clips", cp.last.cid) && C.find(data, "tracks", cp.last.tid) ? cp.last : null;
    cp.seed = last ? cp.seed + 1 : 1;
    var st = { op: "compose", role: $("cp-role").value, style: $("cp-style").value, bars: a + "-" + b, density: +$("cp-dens").value,
               register: $("cp-reg").value, seed: cp.seed };
    if (last) st.tracks = last.tid;
    var chk = K.check(last ? [{ op: "remove", ids: last.cid }, st] : [st]);
    if (!chk.ok) { $("cp-said").textContent = chk.err; return; }
    var pid = proj.id, w = K.work(data, pid), k = 0, had = {};
    var env = { notes: [], now: Date.now(), newId: rid, partName: partName,
      trackName: function (n, inst) { return inst ? t("snd." + inst) : t("track.default", { n: n }); } };
    data.clips.forEach(function (c) { had[c.id] = 1; });
    chk.steps.forEach(function (x) { k += K.apply(w, x, env); });
    var nc = w.data.clips.filter(function (c) { return c.p === pid && !had[c.id]; })[0];
    if (!k || !nc) {
      $("cp-said").textContent = env.notes.indexOf("maxTracks") >= 0 ? t("toast.maxTracks", { n: C.MAX_TRACKS }) : t(env.notes.indexOf("noBars") >= 0 ? "cp.noBars" : "cp.none");
      return;
    }
    H.set(C.mergeStudio(data, w.data), true);
    cp.last = { cid: nc.id, tid: nc.t };
    $("cp-again").disabled = false;
    var tr = C.find(data, "tracks", nc.t);
    var from = env.notes.indexOf("composedSong") >= 0 ? t("cp.song") : env.notes.indexOf("composedKey") >= 0 && proj.key ? t("cp.key", { key: keyName(proj.key) }) : t("cp.c");
    $("cp-said").textContent = t("cp.done", { name: tr ? tr.name : "", a: a, b: b }) + " " + from;
  }
  // ---------- STUDIO-TH TH-2: the score check of a track ----------
  // theory.js (loaded with the commands) checks the track's notes against
  // the song; each finding is a button that goes to its bar. Read only.
  var th = { tid: "" };
  function thLang() { return document.documentElement.lang || "en"; }
  function openCheck(tid) {
    var tr = C.find(data, "tracks", tid);
    if (!tr || !proj) return;
    th.tid = tid;
    cmdLoad().then(function () {
      if (!window.StudioTheory) throw new Error("theory");
      $("th-title").textContent = t("th.title", { name: trLabel(tr) });
      thRun();
      showDlg("th-dlg");
    }).catch(function () { showToast(t("th.load")); });
  }
  function thRun() {
    var TH = window.StudioTheory, list = $("th-list"), tr = C.find(data, "tracks", th.tid);
    list.textContent = ""; $("th-guess").textContent = "";
    if (!TH || !tr || !proj) return;
    var inp = TH.partsOf(C, data, proj.id);
    if (!inp.parts.some(function (x) { return x.id === th.tid; })) { $("th-sum").textContent = t("th.noMidi"); return; }
    var k = proj.key, res = TH.check({ parts: inp.parts, lyrics: inp.lyrics, bars: inp.bars, where: inp.where, isBar: inp.isBar, key: k, bpm: inp.bpm, sig: inp.sig,
      focus: th.tid, dromos: k && k.d ? { k: k.k, d: k.d } : null }), lang = thLang();
    var n = res.findings.length;
    $("th-sum").textContent = !n ? t("th.none") : n === 1 ? t("th.count1") : t("th.count", { n: n });
    var map = tmap();
    res.findings.slice(0, 200).forEach(function (f) {
      var li = el("li"), b = el("button", "th-item th-" + f.sev, TH.text(f, lang));
      b.type = "button";
      b.addEventListener("click", function () { seek(C.secAtBeat(map, f.at)); });
      li.appendChild(b);
      list.appendChild(li);
    });
    if (res.guess && res.guess.fit >= 0.85) $("th-guess").textContent = TH.guessLine(res.guess, lang);
  }
  // ---------- NOTE-1 (ΠΡΦ-4): the score of a track or of the song ----------
  // musicxml.js writes the notes as MusicXML; OpenSheetMusicDisplay (BSD-3,
  // vendor/osmd, loaded on first use) draws it. Read only: the piano roll
  // stays the editor. theory.js adds chord symbols when it loads.
  var sc = { tid: "", turn: 0, xml: "", name: "" };
  function osmdLoad() { return lazyScript("../vendor/osmd/opensheetmusicdisplay.min.js", "opensheetmusicdisplay"); }
  function openScore(tid) {
    var tr = C.find(data, "tracks", tid);
    if (!tr || !proj) return;
    sc.tid = tid;
    $("sc-scope").value = "one";
    showDlg("sc-dlg");
    scRun();
  }
  function scRun() {
    var paper = $("sc-paper"), sum = $("sc-sum"), turn = ++sc.turn, all = $("sc-scope").value === "all", tr = C.find(data, "tracks", sc.tid);
    if (!proj || !tr) return;
    sc.name = all ? (proj.name || trLabel(tr)) : trLabel(tr);
    $("sc-title").textContent = t("sc.title", { name: sc.name });
    paper.textContent = ""; sum.textContent = t("sc.busy"); $("sc-save").disabled = true; sc.xml = "";
    var theory = $("sc-chords").checked ? lazyScript("theory.js", "StudioTheory").catch(function () { return null; }) : Promise.resolve(null);
    Promise.all([mxLoad(), osmdLoad(), theory]).then(function (r) {
      if (turn !== sc.turn || !proj) return;
      var MX = r[0], O = r[1], TH = r[2], song = MX.fromProject(C, data, proj.id, all ? null : [sc.tid]);
      song.title = sc.name;
      if (TH && typeof TH.chordsOf === "function") {
        var pitched = [];
        song.parts.forEach(function (p) { if (!p.drums) pitched = pitched.concat(p.notes); });
        song.chords = TH.chordsOf(pitched, MX.barsOf(song));
      }
      var w = MX.write(song);
      if (!w) { sum.textContent = t("sc.none"); return; }
      sc.xml = w.xml; $("sc-save").disabled = false;
      var o = new O.OpenSheetMusicDisplay(paper, { backend: "svg", autoResize: false, drawTitle: true, drawPartNames: true,
        drawComposer: false, drawCredits: false, followCursor: false });
      return o.load(w.xml).then(function () {
        if (turn !== sc.turn) return;
        o.zoom = paper.clientWidth < 600 ? 0.6 : 0.85;
        o.render();
        sum.textContent = t("sc.sum", { bars: w.bars, n: w.notes });
      });
    }).catch(function () {
      if (turn !== sc.turn) return;
      sum.textContent = "";
      showToast(t("sc.load"));
    });
  }
  function scSave() {
    if (!sc.xml) return;
    var mime = "application/vnd.recordare.musicxml+xml";
    saveBlob(new Blob([sc.xml], { type: mime }), C.fileName(sc.name || "score", "musicxml"), mime, "MusicXML", ".musicxml");
  }
  function scClose() { sc.turn++; hideDlg("sc-dlg"); $("sc-paper").textContent = ""; sc.xml = ""; }
  // TH-4: a MIDI clip's lyrics (a syllable per note onset)
  var lyCid = "";
  function lyNotes(c) { return c.n.filter(function (q) { return q[1] >= c.off - 1e-9 && q[1] < c.off + c.len - 1e-9; }); }
  function openLyrics(cid) {
    var c = C.find(data, "clips", cid);
    if (!c || !C.isMidi(c)) return;
    lyCid = cid;
    $("ly-title").textContent = t("ly.title", { name: clipName(c) });
    $("ly-text").value = c.ly || "";
    $("ly-sum").textContent = "";
    showDlg("ly-dlg");
    cmdLoad().then(lySum, function () { /* the count waits for theory.js */ });
  }
  function lySum() {
    var TH = window.StudioTheory, c = C.find(data, "clips", lyCid);
    if (!TH || !c) return;
    var r = TH.lyricMap(lyNotes(c), $("ly-text").value, 0.03);
    $("ly-sum").textContent = t("ly.sum", { s: r.toks.length, n: r.map.length });
  }
  function saveLyrics() {
    var c = C.find(data, "clips", lyCid);
    if (!c) { hideDlg("ly-dlg"); return null; }
    var v = C.normLyrics($("ly-text").value);
    hideDlg("ly-dlg");
    if (v === (c.ly || "")) return c;
    edit(function () {
      var x = Object.assign({}, c);
      if (v) x.ly = v; else delete x.ly;
      put("clips", C.normClip(x) || c);
    });
    showToast(t(v ? "ly.saved" : "ly.cleared"));
    if (Roll) Roll.render();
    return c;
  }
  // the dromos of the key (key.d) from the instrument notes
  function findDromos() {
    cmdLoad().then(function () {
      var TH = window.StudioTheory;
      if (!TH || !proj) throw new Error("theory");
      var inp = TH.partsOf(C, data, proj.id), g = TH.guess(inp.parts, proj.key);
      if (!g) { $("key-status").textContent = t("tu.noDromosFound"); return; }
      var k = proj.key || { k: g.k, s: /minor|niaventi|usak|sabah|nikriz/.test(g.d) ? "minor" : "major" };
      setProject({ key: { k: k.k, s: k.s, d: g.d } });
      renderKey(); renderTransport();
      $("key-status").textContent = t("tu.dromosFound", { d: t("dr." + g.d), k: KEY_NOTES[g.k], pct: Math.round(g.fit * 100) }) + (g.deg ? " " + TH.degLine(g, thLang()) : "");
    }).catch(function () { $("key-status").textContent = t("th.load"); });
  }
  function tplItem(row, desc, acts) {
    var li = el("li", "row-item tpl-item");
    var box = el("span", "row-open");
    box.appendChild(el("span", "row-title", row.n));
    if (desc) box.appendChild(el("span", "row-desc", desc));
    li.appendChild(box);
    var bar = el("span", "tpl-acts");
    acts.forEach(function (a) {
      var b = el("button", "chip small", t(a[0]));
      b.type = "button";
      setLabel(b, t(a[0]) + ": " + row.n);
      b.addEventListener("click", function () { a[1](row); });
      bar.appendChild(b);
    });
    li.appendChild(bar);
    return li;
  }
  function renderTplLists() {
    if ($("proj-dlg").open) renderProjTpls();
    if ($("add-dlg").open) renderAddTpls();
    if (!$("mc-dlg").open) return;
    var ms = C.tplList(data, "macro"), tt = C.tplList(data, "track"), pt = C.tplList(data, "project");
    $("mc-list").innerHTML = ""; $("tp-tlist").innerHTML = ""; $("tp-plist").innerHTML = "";
    $("mc-none").hidden = ms.length > 0; $("tp-tnone").hidden = tt.length > 0; $("tp-pnone").hidden = pt.length > 0;
    ms.forEach(function (row) {
      var b = C.tplBody(row), n = b ? b.steps.length : 0;
      $("mc-list").appendChild(tplItem(row, t("mc.nSteps", { n: n }), [["mc.run", runMacro], ["mc.edit", openMacroEditor], ["mc.del", tplDel]]));
    });
    tt.forEach(function (row) {
      var b = C.tplBody(row);
      $("tp-tlist").appendChild(tplItem(row, b ? b.tracks.map(function (x) { return x.name; }).join(", ") : "", [["mc.rename", tplRename], ["mc.del", tplDel]]));
    });
    pt.forEach(function (row) {
      var b = C.tplBody(row);
      $("tp-plist").appendChild(tplItem(row, b ? t("proj.desc", { n: b.tracks.length, t: (b.proj.bpm || C.DEFAULT.bpm) + " BPM" }) : "", [["mc.rename", tplRename], ["mc.del", tplDel]]));
    });
  }
  function openMacros() { showDlg("mc-dlg"); renderTplLists(); }
  // the macro editor: a form for one command of commands.js, made from its catalog
  var mcEdit = null;
  function mcVal(arg, v) {
    if (v === "") return arg === "what" ? t("mc.v.all") : t("mc.keep");
    if (arg === "inst") return t("snd." + v);
    if (arg === "role") return t("cp.role." + v);
    if (arg === "fis" || arg === "fos") return t("fade." + v);
    if (/^#/.test(v)) return v;
    return t("mc.v." + v);
  }
  function mcSay(st) {
    return t("mc.op." + st.op) + Object.keys(st).filter(function (k) { return k !== "op"; }).map(function (k, j) {
      var v = st[k];
      return (j ? ", " : ": ") + t("mc.a." + k) + " " + (typeof v === "string" && mcEdit && mcEdit.K.CATALOG[st.op].args[k] && mcEdit.K.CATALOG[st.op].args[k].t === "enum" ? mcVal(k, v) : v);
    }).join("");
  }
  function mceFields() {
    var K = mcEdit.K, op = $("mce-op").value, args = K.CATALOG[op].args, host = $("mce-fields");
    host.innerHTML = "";
    Object.keys(args).forEach(function (k) {
      var spec = args[k], id = "mce-a-" + k, lab = el("label", "field", t("mc.a." + k)), x;
      lab.setAttribute("for", id);
      if (spec.t === "enum" || spec.t === "color") {
        x = el("select");
        var vals = spec.t === "color" ? [""].concat(C.COLORS) : spec.v;
        vals.forEach(function (v) {
          var o = el("option", "", spec.t === "color" && v ? "● " + v : mcVal(k, v));
          o.value = v;
          if (spec.t === "color" && v) o.style.color = v;
          x.appendChild(o);
        });
      } else {
        x = el("input");
        if (spec.t === "num" || spec.t === "int") {
          x.type = "number"; x.min = spec.lo; x.max = spec.hi; x.step = spec.t === "int" ? "1" : "any"; x.inputMode = "decimal";
        } else {
          x.type = "text"; x.maxLength = spec.max || 80; x.autocomplete = "off";
          if (k === "tracks" || k === "ids") x.placeholder = "@sel";
        }
      }
      x.id = id;
      x.setAttribute("data-a", k);
      var row = el("div", "mce-field");
      row.appendChild(lab); row.appendChild(x);
      host.appendChild(row);
    });
    $("mce-err").textContent = "";
  }
  function mceSteps() {
    var host = $("mce-steps");
    host.innerHTML = "";
    $("mce-empty").hidden = mcEdit.steps.length > 0;
    mcEdit.steps.forEach(function (st, k) {
      var li = el("li", "mce-step");
      li.appendChild(el("span", "mce-say", mcSay(st)));
      [["mc.up", "↑", -1], ["mc.down", "↓", 1], ["mc.remove", "✕", 0]].forEach(function (a) {
        var b = el("button", "icon-btn small", a[1]);
        b.type = "button";
        setLabel(b, t(a[0]));
        if ((a[2] < 0 && !k) || (a[2] > 0 && k === mcEdit.steps.length - 1)) b.disabled = true;
        b.addEventListener("click", function () {
          var s = mcEdit.steps;
          if (!a[2]) s.splice(k, 1);
          else { var y = s[k + a[2]]; s[k + a[2]] = s[k]; s[k] = y; }
          mceSteps();
        });
        li.appendChild(b);
      });
      host.appendChild(li);
    });
  }
  function mceAdd() {
    var K = mcEdit.K, op = $("mce-op").value, st = { op: op };
    if (mcEdit.steps.length >= K.MAX_STEPS) return;
    Array.prototype.forEach.call($("mce-fields").querySelectorAll("[data-a]"), function (x) {
      var k = x.getAttribute("data-a"), v = x.value.trim(), spec = K.CATALOG[op].args[k];
      if (v === "" || (spec.t === "enum" && v === spec.def && spec.def === "")) return;
      st[k] = spec.t === "num" || spec.t === "int" ? Number(v) : v;
    });
    var chk = K.check([st]);
    if (!chk.ok) { $("mce-err").textContent = t("mc.bad", { e: chk.err.replace(/^command 1 /, "") }); return; }
    mcEdit.steps.push(st);
    mceSteps();
    mceFields();
  }
  function mceSave() {
    var name = C.clipLine($("mce-name").value, 80);
    if (!mcEdit.steps.length) { $("mce-empty").hidden = false; return; }
    if (!name) { $("mce-name").focus(); return; }
    if (!tplPut(C.tplRow("macro", name, { steps: mcEdit.steps }, mcEdit.id || rid("y")))) return;
    hideDlg("mce-dlg");
    live(t("tp.saved", { n: name }));
  }
  function openMacroEditor(row) {
    cmdLoad().then(function (K) {
      var b = row && row.id ? C.tplBody(row) : null;
      mcEdit = { id: row && row.id ? row.id : "", steps: b ? JSON.parse(JSON.stringify(b.steps)) : [], K: K };
      $("mce-name").value = row && row.id ? row.n : t("mc.defName", { n: C.tplList(data, "macro").length + 1 });
      var sel = $("mce-op");
      sel.innerHTML = "";
      K.ORDER.filter(function (op) { return K.CATALOG[op].kind === "doc"; }).forEach(function (op) {
        var o = el("option", "", t("mc.op." + op));
        o.value = op;
        sel.appendChild(o);
      });
      mceFields();
      mceSteps();
      showDlg("mce-dlg");
    }, function () { showToast(t("mc.load")); });
  }

  function smkClips() {
    return (selIds().length ? selClips() : [C.find(data, "clips", selClip)]).filter(function (c) { return c && !C.isMidi(c) && buffers[c.s]; })
      .sort(function (a, b) { return a.at - b.at || (a.t < b.t ? -1 : 1); }).slice(0, SMK_MAX);
  }
  // the clip's sound as Float32 channels at the source's rate
  function smkSound(c) {
    var buf = buffers[c.s], sr = buf.sampleRate, r = C.clipRate(c), len = Math.min(c.len, SMK_MAX_SEC);
    var n = Math.max(1, Math.floor(len * sr * r)), a0 = Math.floor(c.off * sr), g = C.dbToGain(c.gain), out = [];
    for (var ch = 0; ch < buf.numberOfChannels; ch++) {
      var src = buf.getChannelData(ch), d = new Float32Array(Math.min(n, Math.max(1, src.length - (c.rv === 1 ? 0 : a0))));
      for (var i = 0; i < d.length; i++) {
        var k = c.rv === 1 ? src.length - 1 - a0 - i : a0 + i;
        d[i] = (k >= 0 && k < src.length ? src[k] : 0) * g * C.fadeGainAt(c, i / sr / r);
      }
      out.push(d);
    }
    return { chans: out, sr: sr };
  }
  function makeInstrument() {
    var list = smkClips();
    if (!list.length) { showToast(t("smk.none")); return; }
    if (!fsApi()) { showToast(t("smp.noDisk")); return; }
    if (tracks().length >= C.MAX_TRACKS) { showToast(t("toast.maxTracks", { n: C.MAX_TRACKS })); return; }
    var one = list.length === 1, snd = list.map(smkSound), name = C.clipLine(clipName(list[0]) + " · " + t(one ? "smk.one" : "smk.kit"), 60);
    busy(t("smk.busy"));
    (one ? lazyScript("tunedsp.js", "StudioTuneDsp") : Promise.resolve(null)).then(function (T) {
      var root = 60;
      if (T) {
        var mono = snd[0].chans[0], tr = T.yin(mono, snd[0].sr), f = [];
        for (var i = 0; i < tr.f0.length; i++) if (tr.f0[i] > 0) f.push(tr.f0[i]);
        f.sort(function (a, b) { return a - b; });
        if (f.length >= 3) root = Math.max(0, Math.min(127, Math.round(69 + 12 * Math.log(f[f.length >> 1] / 440) / Math.LN2)));
      }
      var files = snd.map(function (s, k) { return { name: "s" + String(k + 1).padStart(4, "0") + ".wav", blob: new Blob([C.wavBytes(s.chans, s.sr, 16)], { type: "audio/wav" }) }; });
      var lines = ["// " + name.replace(/[\r\n]+/g, " ") + " (made in orOS Studio from your own sound)"];
      if (one) lines.push("<region> sample=s0001.wav lokey=0 hikey=127 pitch_keycenter=" + root + " ampeg_release=0.25");
      else files.forEach(function (f, k) { lines.push("<region> sample=" + f.name + " key=" + (SMK_KEY + k) + " pitch_keycenter=" + (SMK_KEY + k) + " loop_mode=one_shot ampeg_release=0.05"); });
      return SND.save(name, one ? "piano" : "drums", lines.join("\n") + "\n", files).then(function (e) {
        busy(null);
        var nt = null;
        edit(function () {
          nt = addTrack(e.name, e.kind);
          if (nt) { var f2 = soundFields(nt, "sm:" + e.id); if (f2) put("tracks", C.normTrack(Object.assign({}, nt, f2))); }
        });
        if (!nt) return;
        var a = audio();
        if (a) loadSmps(a, [e.id], function () { syncKb(); }, true);
        showToast(one ? t("smk.doneOne", { name: e.name, note: noteName(root) }) : t("smk.doneKit", { name: e.name, n: files.length }));
      });
    }).then(null, function () { busy(null); showToast(t("smp.importFail")); });
  }
  // ---------- STUDIO-DAW E8: an instrument plugin of this computer sampled into an instrument ----------
  // autosample.js asks orOS Bridge for each note (with the sound set in the
  // plugin's window) and the notes become an .sfz instrument on the orOS disk
  // (SND.save), which then plays here with no bridge. «Use it» puts it on the
  // track and switches the plugin's slot off, one step of Undo.
  var asJob = null, asTid = null;
  function asSlot(tr) { var b = tr && !tr.br ? C.bridgeSlot(tr.fx) : null; return b && b.x.br.i === 1 ? b : null; }
  function asItems() {
    var A = window.StudioAutosample;
    return A ? A.plan({ lo: +$("as-lo").value, hi: +$("as-hi").value, step: +$("as-step").value, layers: +$("as-vel").value }) : [];
  }
  function asNum(id, lo, hi, d) { var v = +$(id).value; return isFinite(v) && v > 0 ? clamp(v, lo, hi) : d; }
  function asEstimate() {
    var A = window.StudioAutosample;
    if (!A) return;
    var e = A.estimate(asItems(), asNum("as-hold", 0.2, 10, 2), asNum("as-tail", 0.2, 10, 3), BR_RATE);
    if (asAll()) {
      var k = asChosen().length, sec = e.seconds * k, mb = e.mb * k;
      $("as-est").textContent = !asPresets ? "" : t("sa.estAll", { p: k, n: e.notes,
        time: sec >= 3600 ? t("sa.hours", { n: numTxt(Math.round(sec / 360) / 10, 1) }) : t("sa.mins", { n: Math.max(1, Math.round(sec / 60)) }),
        size: mb >= 1000 ? t("sa.gb", { n: numTxt(Math.round(mb / 100) / 10, 1) }) : t("sa.mb", { n: numTxt(mb, 0) }) });
      return;
    }
    $("as-est").textContent = t("sa.est", { n: e.notes, min: Math.max(1, Math.round(e.seconds / 60)), mb: numTxt(e.mb, 0) });
  }
  // ---- E9: every preset, unattended (orOS Bridge 0.13.0 lists and loads them) ----
  // The job is kept on this device (localStorage, never synced) after every
  // preset, so a stop, a closed bridge or a closed page continues where it was.
  var AS_KEY = "oros-studio-asjob", asPresets = null, asPresetsOf = "", asWake = null;
  function asAll() { return $("as-what").value === "all"; }
  function asChosen() {
    var g = $("as-group").value;
    return (asPresets || []).filter(function (p) { return g === "*" || p.group === g; });
  }
  function asSaved() { try { var j = JSON.parse(localStorage.getItem(AS_KEY) || "null"); return j && j.p && Array.isArray(j.list) && Array.isArray(j.done) ? j : null; } catch (e) { return null; } }
  function asKeep(j) { try { if (j) localStorage.setItem(AS_KEY, JSON.stringify(j)); else localStorage.removeItem(AS_KEY); } catch (e) {} }
  function asWhat() {
    var all = asAll();
    $("as-name").hidden = $("as-name-l").hidden = all;
    $("as-group").hidden = $("as-group-l").hidden = !all || !asPresets;
    if (all) asFind(); else asEstimate();
  }
  function asFind() {
    var A = window.StudioAutosample, tr = C.find(data, "tracks", asTid), b = asSlot(tr);
    if (!A || !b) return;
    if (asPresets && asPresetsOf === b.x.br.p) { asFill(); return; }
    $("as-said").textContent = t("sa.finding");
    $("as-go").disabled = true;
    blBridge().then(function (BR) { return A.listPresets(BR, b.x.br.p, BR_RATE); }).then(function (list) {
      $("as-go").disabled = false;
      if (!list.length) { $("as-what").value = "cur"; asWhat(); $("as-said").textContent = t("sa.none", { name: b.x.br.n }); return; }
      asPresets = list; asPresetsOf = b.x.br.p;
      $("as-said").textContent = "";
      asFill();
    }, function (err) {
      $("as-go").disabled = false;
      $("as-what").value = "cur"; asWhat();
      $("as-said").textContent = asErr(err, b);
    });
  }
  function asFill() {
    var A = window.StudioAutosample, sel = $("as-group"), v = sel.value || "*";
    sel.innerHTML = "";
    var add = function (val, txt) { var o = document.createElement("option"); o.value = val; o.textContent = txt; sel.appendChild(o); };
    add("*", t("sa.allN", { n: asPresets.length }));
    A.groups(asPresets).forEach(function (g) { add(g.group, (g.group || t("sa.noGroup")) + " (" + g.n + ")"); });
    sel.value = sel.querySelector('option[value="' + (window.CSS && CSS.escape ? CSS.escape(v) : v) + '"]') ? v : "*";
    $("as-group").hidden = $("as-group-l").hidden = false;
    asEstimate();
  }
  function asErr(err, b) {
    var m = err && err.message;
    return m === "pair" ? t("bl.pair", { name: b.x.br.n }) : m === "unknown op" ? t("sa.oldBridge") : err && err.bridge ? t("bl.off", { name: b.x.br.n }) : t("sa.fail");
  }
  function asWakeOn() {
    try { if (navigator.wakeLock && !asWake) navigator.wakeLock.request("screen").then(function (w) { asWake = w; w.addEventListener("release", function () { asWake = null; }); }, function () {}); } catch (e) {}
  }
  function asWakeOff() { try { if (asWake) asWake.release(); } catch (e) {} asWake = null; }
  function asContinueBtn(b) {
    var j = asSaved(), btn = $("as-cont");
    btn.hidden = !(j && b && j.p === b.x.br.p);
    if (!btn.hidden) btn.textContent = t("sa.cont", { k: j.done.length, n: j.list.length });
  }
  // job { p, n (plugin's name), kind, s: settings, list: [{ i, name, group }], done: [i], made, left: [{ i, name, why }] }
  function runAllPresets(j) {
    var A = window.StudioAutosample, tr = C.find(data, "tracks", asTid), b = asSlot(tr);
    if (!A || !b || asJob || !j) return;
    var job = { stop: false, all: true }, todo = j.list.filter(function (p) { return j.done.indexOf(p.i) < 0; }), kind = j.kind || instOf(tr);
    var items = A.plan(j.s);
    asJob = job;
    asBusy(true);
    asWakeOn();
    $("as-cont").hidden = true;
    $("as-said").textContent = t("bl.preparing");
    var said = function () { $("as-said").textContent = t("sa.presetAt", { k: j.done.length + 1, n: j.list.length, name: j.cur || "" }); };
    var mark = function (pr) { j.done.push(pr.i); j.cur = ""; asKeep(j); };
    blBridge().then(function (BR) {
      return A.runPresets(BR, { plugin: j.p, sr: BR_RATE, hold: j.s.hold, tail: j.s.tail, items: items, presets: todo, cancelled: function () { return job.stop; } }, {
        preset: function (k, n, pr) { j.cur = pr.name; said(); },
        note: function (k, n) { $("as-said").textContent = t("sa.presetAt", { k: j.done.length + 1, n: j.list.length, name: j.cur }) + " " + t("sa.noteAt", { k: k, n: n }); },
        save: function (pr, r) {
          var files = r.notes.map(function (q) {
            var it = q.item;
            return { name: "n" + it.key + "-v" + it.vel + ".wav", blob: new Blob([C.wavBytes(q.chans, BR_RATE, 24)], { type: "audio/wav" }), it: it };
          });
          var nm = A.presetName(j.n, pr);
          var text = A.sfz(nm, files.map(function (f) { return Object.assign({ file: f.name }, f.it); }));
          return SND.save(nm, kind, text, files.map(function (f) { return { name: f.name, blob: f.blob }; })).then(function (e) {
            if (!e) throw new Error("save");
            j.made = (j.made | 0) + 1;
            mark(pr);
          });
        },
        skip: function (pr, why) { j.left = (j.left || []).concat([{ i: pr.i, name: pr.name, why: why }]).slice(-200); mark(pr); }
      });
    }).then(function () {
      asJob = null; asBusy(false); asWakeOff();
      asKeep(null);
      var left = (j.left || []).length, msg = t("sa.allDone", { n: j.made | 0, name: j.n }) + (left ? " " + t("sa.left", { n: left }) : "");
      $("as-said").textContent = msg;
      showToast(msg);
      renderTrackDlgIfOpen();
    }, function (err) {
      var was = job.stop;
      asJob = null; asBusy(false); asWakeOff();
      asKeep(j);
      asContinueBtn(b);
      $("as-said").textContent = (was ? "" : asErr(err, b) + " ") + t("sa.paused", { k: j.done.length, n: j.list.length });
    });
  }
  function startAllPresets() {
    var tr = C.find(data, "tracks", asTid), b = asSlot(tr), list = asChosen();
    if (!b || !list.length) return;
    var j = { p: b.x.br.p, n: b.x.br.n || tr.name, kind: instOf(tr), list: list, done: [], made: 0, left: [],
              s: { lo: +$("as-lo").value, hi: +$("as-hi").value, step: +$("as-step").value, layers: +$("as-vel").value,
                   hold: asNum("as-hold", 0.2, 10, 2), tail: asNum("as-tail", 0.2, 10, 3) } };
    asKeep(j);
    runAllPresets(j);
  }
  function openAutosample() {
    var tr = C.find(data, "tracks", dlgTrack), b = asSlot(tr);
    if (asJob && asJob.all) { hideDlg("track-dlg"); showDlg("as-dlg"); return; }   // the presets being sampled
    if (!b) return;
    if (!fsApi()) { showToast(t("smp.noDisk")); return; }
    lazyScript("autosample.js", "StudioAutosample").then(function () {
      asTid = tr.id;
      var notes = [];
      for (var m = 21; m <= 108; m++) notes.push(m);
      var fill = function (id, list, say, v) {
        var sel = $(id); sel.innerHTML = "";
        list.forEach(function (x) { var o = document.createElement("option"); o.value = x; o.textContent = say(x); sel.appendChild(o); });
        sel.value = String(v);
      };
      fill("as-lo", notes, noteName, 36); fill("as-hi", notes, noteName, 84);
      fill("as-step", [1, 2, 3, 4, 6, 12], function (x) { return t(x === 1 ? "sa.step1" : "sa.stepN", { n: x }); }, 3);
      fill("as-vel", [1, 2, 3, 4], function (x) { return String(x); }, 3);
      $("as-name").value = C.clipLine(b.x.br.n || tr.name, 60);
      $("as-hint").textContent = t("sa.hint", { name: b.x.br.n || "" });
      $("as-said").textContent = "";
      $("as-what").value = "cur";
      $("as-group").innerHTML = "";
      asBusy(false);
      asWhat();
      asContinueBtn(b);
      hideDlg("track-dlg");
      showDlg("as-dlg");
    }, function () { showToast(t("sa.fail")); });
  }
  function asBusy(on) {
    $("as-go").hidden = on; $("as-stop").hidden = !on;
    ["as-what", "as-group", "as-name", "as-lo", "as-hi", "as-step", "as-vel", "as-hold", "as-tail"].forEach(function (id) { $(id).disabled = on; });
    if (on) $("as-cont").hidden = true;
  }
  function runAutosample() {
    var A = window.StudioAutosample, tr = C.find(data, "tracks", asTid), b = asSlot(tr);
    if (!A || !b || asJob) return;
    var name = C.clipLine($("as-name").value, 60) || b.x.br.n || "Sampled", items = asItems();
    var hold = asNum("as-hold", 0.2, 10, 2), tail = asNum("as-tail", 0.2, 10, 3), job = { stop: false }, BR = null;
    asJob = job;
    asBusy(true);
    $("as-said").textContent = t("bl.preparing");
    blBridge().then(function (B) {
      BR = B;
      return BL ? BL.saveAll() : null;            // the sound set in the plugin's window, kept first
    }).then(function () { return blHost().readState(b.x.u); }).then(function (state) {
      return A.run(BR, { plugin: b.x.br.p, state: state, sr: BR_RATE, hold: hold, tail: tail, items: items, cancelled: function () { return job.stop; } },
        function (k, n) { $("as-said").textContent = t("sa.progress", { k: k, n: n }); });
    }).then(function (r) {
      if (r.silent) throw new Error("silent");
      $("as-said").textContent = t("sa.saving");
      var files = r.notes.map(function (q) {
        var it = q.item;
        return { name: "n" + it.key + "-v" + it.vel + ".wav", blob: new Blob([C.wavBytes(q.chans, BR_RATE, 24)], { type: "audio/wav" }), it: it };
      });
      var text = A.sfz(name, files.map(function (f) { return Object.assign({ file: f.name }, f.it); }));
      return SND.save(name, instOf(tr), text, files.map(function (f) { return { name: f.name, blob: f.blob }; })).then(function (e) { if (!e) throw new Error("save"); return { e: e, n: files.length }; });
    }).then(function (res) {
      asJob = null; asBusy(false);
      var tr2 = C.find(data, "tracks", asTid), b2 = asSlot(tr2), f = tr2 ? soundFields(tr2, "sm:" + res.e.id) : null;
      if (f) {
        if (b2) f.fx = C.normFx(tr2.fx.map(function (x) { return x.u === b2.x.u ? Object.assign({}, x, { on: false }) : x; }));
        setTrack(tr2.id, f);
      }
      hideDlg("as-dlg");
      // said after the samples load, so the loader's own "is ready" does not cover it
      var say = function () { showToast(t("sa.done", { name: res.e.name, n: res.n })); }, a = f ? audio() : null;
      if (a) loadSmps(a, [res.e.id], function () { syncKb(); replayIfPlaying(); say(); }, true);
      else say();
    }, function (err) {
      var was = job.stop;
      asJob = null; asBusy(false);
      $("as-said").textContent = was ? t("sa.stopped") : err && err.message === "silent" ? t("sa.silent") : err && err.message === "pair" ? t("bl.pair", { name: b.x.br.n }) : err && err.bridge ? t("bl.off", { name: b.x.br.n }) : t("sa.fail");
    });
  }
  function noteName(m) { return ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][m % 12] + (Math.floor(m / 12) - 1); }
  function renderSmpList() {
    var ul = $("smp-items");
    ul.innerHTML = "";
    var packs = SND.list();
    Promise.all(packs.map(function (e) { return SND.kept(e.id).then(function (k) { return k ? e : null; }); })).then(function (kept) {
      kept = kept.filter(Boolean);
      kept.forEach(function (e) {
        var li = el("li", "smp-item"), nm = el("span", "smp-name", packName(e)), sz = el("span", "hint small", t("smp.size", { mb: (e.bytes / 1e6).toFixed(1) }));
        var b = el("button", "chip", t("smp.remove"));
        b.type = "button";
        b.addEventListener("click", function () {
          SND.forget(e.id).then(function () { showToast(t("smp.removed", { name: packName(e) })); renderSmpList(); });
        });
        li.appendChild(nm); li.appendChild(sz); li.appendChild(b);
        ul.appendChild(li);
      });
      SND.users().forEach(function (e) {
        var li = el("li", "smp-item");
        li.appendChild(el("span", "smp-name", e.name));
        li.appendChild(el("span", "hint small", t("smp.mine") + " · " + t("smp.size", { mb: (e.bytes / 1e6).toFixed(1) })));
        ul.appendChild(li);
      });
      $("smp-none").hidden = kept.length + SND.users().length > 0;
      $("smp-user-note").hidden = !SND.users().length;
    });
  }
  // Free sounds: single sounds from oros-sounds, added as audio clips with their licence card
  var fsAudio = null, fsBtn = null;
  function fsStop() {
    if (fsAudio) { fsAudio.pause(); URL.revokeObjectURL(fsAudio.src); fsAudio = null; }
    if (fsBtn) { fsBtn.textContent = t("fs.play"); fsBtn = null; }
  }
  function fsName(x) { return (x.names && x.names[LANG]) || x.name; }
  function fsPlay(x, b) {
    var again = fsBtn === b;
    fsStop();
    if (again) return;
    fsBtn = b; b.textContent = t("fs.stop");
    SND.sampleBlob(x).then(function (blob) {
      if (fsBtn !== b) return;
      fsAudio = new Audio(URL.createObjectURL(blob));
      fsAudio.addEventListener("ended", function () { if (fsBtn === b) fsStop(); });
      return fsAudio.play();
    }).then(null, function () { if (fsBtn === b) fsStop(); showToast(t("fs.fail", { name: fsName(x) })); });
  }
  function fsAdd(x) {
    var name = fsName(x);
    busy(t("busy.import", { name: name }));
    SND.sampleBlob(x).then(function (blob) {
      busy(null);
      var f = new File([blob], C.clipLine(name, C.MAX_NAME - 4) + ".mp3", { type: "audio/mpeg" });
      return importFiles([f], [{ k: x.lic, by: x.by, title: x.name, url: x.url }]);
    }, function () { busy(null); showToast(t("fs.fail", { name: name })); });
  }
  function openFreeSounds() {
    var host = $("fs-groups");
    host.innerHTML = "";
    $("fs-status").textContent = t("fs.loading");
    showDlg("fs-dlg");
    SND.samples().then(function (groups) {
      $("fs-status").textContent = groups.length ? "" : t("fs.none");
      groups.forEach(function (g) {
        host.appendChild(el("h3", "", (g.names && g.names[LANG]) || g.name));
        var ul = el("ul", "smp-items");
        g.items.forEach(function (x) {
          var li = el("li", "smp-item"), p = el("button", "chip", t("fs.play")), ad = el("button", "chip", t("fs.add"));
          p.type = ad.type = "button";
          p.addEventListener("click", function () { fsPlay(x, p); });
          ad.addEventListener("click", function () { fsStop(); hideDlg("fs-dlg"); fsAdd(x); });
          li.appendChild(el("span", "smp-name", fsName(x)));
          li.appendChild(el("span", "hint small", x.dur.toFixed(1).replace(".", LANG === "en" ? "." : ",") + " s"));
          li.appendChild(p); li.appendChild(ad);
          ul.appendChild(li);
        });
        host.appendChild(ul);
      });
    });
  }
  // ---------- 9c. Plugins on this computer (orOS Bridge) ----------
  // The person's own VST3 and CLAP plugins, hosted by orOS Bridge on
  // this computer (bridge.js). A track is "frozen" through one: its
  // dry sound (clips and notes, before effects, fader and pan) or, for
  // an instrument plugin, its notes as MIDI, rendered offline at 48 kHz
  // into a new audio track; the original is muted, all one undo step.
  // The frozen track keeps br {id, name, st, from}: the plugin, its
  // state on the disk (st) and the track it came from, so it can be
  // frozen again with the same sound.
  // ---------- STUDIO-DAW D8: your plugins live in a chain (brlive.js) ----------
  // A chain slot { id: "bridge", br: { p, n, i } } plays the plugin through
  // orOS Bridge: brlive.js renders the track's sound up to the slot a little
  // ahead and sends it there; what comes back plays into the rest of the
  // chain. Without the bridge the slot is skipped (the rest plays).
  var BL = null, blStart = 0, dataVer = 0, blWarned = {};
  function blLoad() {
    if (BL) return Promise.resolve(BL);
    return lazyScript("brlive.js", "StudioBrLive").then(function (make) { if (!BL) BL = make(blHost()); return BL; });
  }
  // the bridge, connected and paired → StudioBridge (rejects otherwise)
  function blBridge() {
    return brLib().then(function (B) { return B.connect(); }).then(function (r) {
      if (r !== "ok") throw new Error("pair");
      return BRG;
    });
  }
  function blHost() {
    return {
      bridge: function () { return BRG; },
      tracks: tracks,
      ver: function () { return dataVer; },
      t: t, toast: showToast,
      input: blInput,
      notes: function (tr) {
        var out = [];
        passNotes(0, C.MAX_SEC).forEach(function (q) {
          var v = Math.min(127, Math.round(q.v * (q.g == null ? 1 : q.g)));
          if (q.t === tr.id && v >= 1 && !q.cc) out.push([q.at, q.end, q.p, v]);
        });
        return out;
      },
      place: function (tid, chans, when, sr) {
        var a = actx, n = trackNodes[tid];
        if (!a || !n || !playing || !chans[0] || !chans[0].length) return;
        var b = a.createBuffer(2, chans[0].length, sr), sn = a.createBufferSource();
        b.getChannelData(0).set(chans[0]); b.getChannelData(1).set(chans[1] || chans[0]);
        sn.buffer = b; sn.connect(n.input);
        var at = when + n.shift;
        sn.start(Math.max(at, a.currentTime));
        playing.sources.push({ stop: function () { try { sn.stop(); } catch (e) {} }, disconnect: function () { try { sn.disconnect(); } catch (e) {} }, end: at + b.duration });
      },
      readState: function (u) {
        var fs = fsApi();
        if (!fs) return Promise.resolve("");
        return Promise.resolve(fs.readBlob(BR_DIR + "/" + u + ".txt")).then(function (b) { return b ? b.text() : ""; }, function () { return ""; });
      },
      writeState: function (u, b64) {
        var fs = fsApi();
        if (!fs) return Promise.resolve();
        return Promise.resolve(fs.mkdir ? fs.mkdir(BR_DIR) : null).then(function () {
          return fs.writeBlob(BR_DIR + "/" + u + ".txt", new Blob([b64], { type: "text/plain" }));
        }).then(null, function () {});
      }
    };
  }
  // The track's sound up to slot k (its clips, take effects and the effects
  // above the slot; the built-in or sampled instrument for its notes), from
  // a to b at sr, PRE seconds rendered before a so tails come in → [L, R]
  function blInput(tr, k, a, b, sr) {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return Promise.reject(new Error("noaudio"));
    var pre = Math.min(a, 1), a0 = a - pre, len = Math.max(1, Math.ceil((b - a0) * sr)), skip = Math.round(pre * sr);
    var items = tr.fx.slice(0, k), clips = clipsOf(tr.id), sp = smpOf(tr), oc = new OAC(2, len, sr);
    var takes = clips.filter(function (c) { return !C.isMidi(c) && c.fx && c.fx.length; }).map(function (c) { return c.fx; });
    return FX.preparePage([items].concat(takes)).then(function () { return FX.ensure(oc, [items].concat(takes)); })
      .then(function () { return sp ? SND.ensure(audio() || oc, [sp]) : null; }).then(function () {
        var out = oc.createGain(), notes = passNotes(a0, b).filter(function (q) { return q.t === tr.id; });
        out.connect(oc.destination);
        var inst = FX.instrumentOf(items), ev = [];
        if (inst) notes.forEach(function (q) { ev = ev.concat(noteMidi(q, a0, 0, 0)); });
        var chain = FX.insert(oc, "bi" + tr.id, items, out, true, null, { times: [Object.assign({ at: 0 }, transport(a0))], midi: ev.length ? ev : null });
        var input = chain || out, tk = {};
        clips.forEach(function (c) {
          if (C.isMidi(c) || !c.fx || !c.fx.length) return;
          var kk = FX.insert(oc, "k" + c.id, c.fx, input, true, null, { times: [Object.assign({ at: 0 }, clipTransport(c, a0))] });
          if (kk) tk[c.id] = kk;
        });
        clips.forEach(function (c) { if (!C.isMidi(c) && C.clipEnd(c) > a0 && c.at < b) scheduleClip(oc, c, a0, b, 0, input, null, tk); });
        if (!inst) {
          var n = { id: tr.id, nx: false, input: input, inst: instOf(tr), smp: sp };
          notes.forEach(function (q) { scheduleNote(oc, q, a0, 0, n, null); });
        }
        var p = oc.startRendering();
        if (!p || typeof p.then !== "function") p = new Promise(function (res) { oc.oncomplete = function (e) { res(e.renderedBuffer); }; });
        return p;
      }).then(function (buf) { return [buf.getChannelData(0).subarray(skip), buf.getChannelData(1).subarray(skip)]; });
  }
  // ---------- FRZ-1: a track frozen to audio (Chris 2026-12-07, synced FLAC) ----------
  // The track's sound through its whole chain (instrument, effects, their
  // automation, take effects), before its fader and pan, rendered once and
  // played instead of the chain. The chain stays in the project; when the
  // chain or the clips change after the freeze (sig), or the file cannot
  // be read, the chain plays again: the sound is never a stale one.
  var FZ_DIR = "/internal/Studio/frozen", FZ_TAIL = 10, fzBufs = {}, fzLoading = {};
  function fzSig(tr) { return C.freezeSig(tr, clipsOf(tr.id), tmap()); }
  function fzBuf(tr) {
    if (!tr || !tr.fz) return null;
    var b = fzBufs[tr.fz.path];
    return b && b !== "err" && tr.fz.sig === fzSig(tr) ? b : null;
  }
  // the frozen files of the open project, decoded (once each) → true when one more is ready
  function ensureFrozen() {
    var fs = fsApi(), want = tracks().filter(function (tr) { return tr.fz && !fzBufs[tr.fz.path] && !fzLoading[tr.fz.path]; });
    if (!fs || !want.length) return Promise.resolve(false);
    var ctx = audio() || new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, 48000);
    return Promise.all(want.map(function (tr) {
      var p = tr.fz.path;
      fzLoading[p] = 1;
      return Promise.resolve(fs.readBlob(p)).then(function (b) {
        if (!b) throw new Error("nofile");
        return b.arrayBuffer();
      }).then(function (ab) { return ctx.decodeAudioData(ab); }).then(function (buf) { fzBufs[p] = buf; delete fzLoading[p]; return true; },
        function () { fzBufs[p] = "err"; delete fzLoading[p]; return false; });
    })).then(function (r) { return r.some(Boolean); });
  }
  // plays a frozen track's sound over [from, to) of the song at `when` into n.input
  function schedFrozen(a, n, buf, fz, from, to, when, sources) {
    var off = from - fz.a, dur = Math.min(to, fz.b) - Math.max(from, fz.a);
    if (dur <= 0) return;
    var sn = a.createBufferSource();
    sn.buffer = buf; sn.connect(n.input);
    var at = when + Math.max(0, fz.a - from);
    sn.start(Math.max(at, a.currentTime || 0), Math.max(0, off), dur);
    if (sources) sources.push({ stop: function () { try { sn.stop(); } catch (e) {} }, disconnect: function () { try { sn.disconnect(); } catch (e) {} }, end: at + dur });
  }
  // the track alone through its whole chain over [0, end + tail) → [L, R], the tail's silence cut
  function fzRender(tr, sr) {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return Promise.reject(new Error("noaudio"));
    var b = Math.min(C.MAX_SEC, songLen() + FZ_TAIL), len = Math.max(1, Math.ceil(b * sr));
    var items = tr.fx, clips = clipsOf(tr.id), sp = smpOf(tr), oc = new OAC(2, len, sr);
    var takes = clips.filter(function (c) { return !C.isMidi(c) && c.fx && c.fx.length; }).map(function (c) { return c.fx; });
    return FX.preparePage([items].concat(takes)).then(function () { return ensureStretch(true); }).then(function () { return FX.ensure(oc, [items].concat(takes)); })
      .then(function () { return sp ? SND.ensure(audio() || oc, [sp]) : null; }).then(function () {
        var out = oc.createGain(), notes = withCc(passNotes(0, b), 0, b).filter(function (q) { return q.t === tr.id; });
        out.connect(oc.destination);
        var inst = FX.instrumentOf(items), ev = [];
        if (inst) notes.forEach(function (q) { ev = ev.concat(noteMidi(q, 0, 0, 0)); });
        var lat = FX.chainLatency(items, sr);
        var chain = FX.insert(oc, "fz" + tr.id, items, out, true, tr.auto, { times: [Object.assign({ at: 0 }, transport(0))], midi: ev.length ? ev : null });
        var input = chain || out, tk = {};
        clips.forEach(function (c) {
          if (C.isMidi(c) || !c.fx || !c.fx.length) return;
          var kk = FX.insert(oc, "k" + c.id, c.fx, input, true, null, { times: [Object.assign({ at: 0 }, clipTransport(c, 0))] });
          if (kk) tk[c.id] = kk;
        });
        clips.forEach(function (c) { if (!C.isMidi(c) && !c.mu && c.at < b) scheduleClip(oc, c, 0, b, 0, input, null, tk); });
        if (!inst) {
          var n = { id: tr.id, nx: false, input: input, inst: instOf(tr), smp: sp };
          notes.forEach(function (q) { scheduleNote(oc, q, 0, 0, n, null); });
        }
        var p = oc.startRendering();
        if (!p || typeof p.then !== "function") p = new Promise(function (res) { oc.oncomplete = function (e) { res(e.renderedBuffer); }; });
        return p.then(function (buf) { return { buf: buf, lat: lat }; });
      }).then(function (r) {
        var L = r.buf.getChannelData(0).subarray(r.lat), R = r.buf.getChannelData(1).subarray(r.lat), end = L.length, floor = Math.pow(10, -96 / 20);
        var keep = Math.ceil(songLen() * sr);
        while (end > keep && Math.abs(L[end - 1]) < floor && Math.abs(R[end - 1]) < floor) end--;
        return [new Float32Array(L.subarray(0, end)), new Float32Array(R.subarray(0, end))];
      });
  }
  var fzBusy = false;
  function freezeTrack(tid) {
    var tr = C.find(data, "tracks", tid);
    if (!tr || fzBusy) return;
    if (rppOff()) return;                         // RT1: REAPER freezes its own tracks (RT3)
    var why = C.freezeBlock(tracks(), tr, clipsOf(tid));
    if (why) { showToast(t("fz.no." + why)); return; }
    if (clipsOf(tid).some(function (c) { return !C.isMidi(c) && !buffers[c.s]; })) { showToast(t("toast.missing")); return; }
    var fs = fsApi();
    if (!fs || typeof fs.writeBlob !== "function") { showToast(t("fz.noDisk")); return; }
    var sr = prefs.rate || 48000, pid = proj.id, sig = fzSig(tr), at = Date.now();     // at the export rate: an export plays it sample for sample
    var path = FZ_DIR + "/" + pid + "/" + tid + "-" + at + ".flac";
    fzBusy = true;
    live(t("fz.busy", { name: trLabel(tr) }));
    showToast(t("fz.busy", { name: trLabel(tr) }));
    fzRender(tr, sr).then(function (chans) {
      return flacLoad().then(function (F) {
        return new Promise(function (ok, fail) {
          var enc = new F.Encoder(chans, sr, 24, { title: trLabel(tr) });
          (function step() { try { if (enc.step(16)) { ok(enc.bytes()); return; } } catch (e) { fail(e); return; } soon(step); })();
        });
      }).then(function (bytes) {
        return Promise.resolve(fs.mkdir ? fs.mkdir(FZ_DIR + "/" + pid) : null).then(function () {
          return fs.writeBlob(path, new Blob([bytes], { type: "audio/flac" }));
        }).then(function () {
          var b = (audio() || null), buf = b ? b.createBuffer(2, chans[0].length, sr) : null;
          if (buf) { buf.getChannelData(0).set(chans[0]); buf.getChannelData(1).set(chans[1]); fzBufs[path] = buf; }
          return chans[0].length / sr;
        });
      });
    }).then(function (secs) {
      fzBusy = false;
      var now = C.find(data, "tracks", tid);
      if (!now || !proj || proj.id !== pid || fzSig(now) !== sig) { showToast(t("fz.changed")); return; }
      var old = now.fz;
      setTrack(tid, { fz: { path: path, a: 0, b: secs, sig: sig, at: at } });
      if (old && old.path !== path) fzForget(old.path);
      showToast(t("fz.done", { name: trLabel(now) }));
      replayIfPlaying();
    }, function () { fzBusy = false; showToast(t("fz.fail")); });
  }
  function fzForget(path) {
    delete fzBufs[path];
    var fs = fsApi();
    if (fs && typeof fs.rm === "function") { try { Promise.resolve(fs.rm(path)).catch(function () {}); } catch (e) { /* gone */ } }
  }
  function unfreezeTrack(tid) {
    var tr = C.find(data, "tracks", tid);
    if (!tr || !tr.fz) return;
    var path = tr.fz.path;
    setTrack(tid, { fz: undefined });
    fzForget(path);
    showToast(t("fz.undone", { name: trLabel(tr) }));
    replayIfPlaying();
  }
  // ---------- LITE-1: light playback when the device cannot keep up (Chris 2026-12-21) ----------
  // Every chain runs on the browser's one audio thread. A phone that cannot
  // keep up loses blocks hundreds of times a second: the song sounds
  // distorted and dirty at any volume, not cut. While a song plays Studio
  // counts the dropouts and times every chain (PERF-1); when the device falls
  // behind it offers light playback: the heaviest tracks are rendered once,
  // on this device and in memory only, through their whole chain before the
  // fader and pan (as a freeze, FRZ-1), and play from that sound until the
  // rest fits. Nothing is written into the song or onto the disk, so a song
  // linked to REAPER can play light too; an export still runs every chain;
  // a track whose chain, automation, clips or tempo change plays live again
  // (the freeze signature).
  var LITE_MB = 384, LITE_MB_PHONE = 768, LITE_FIT = 55, LITE_HOT = 85;   // memory for prepared tracks; load % left live; load % that counts as behind
  var lite = {}, liteBusy = false, liteW = null, liteAsked = {}, liteOffered = [];
  function liteBuf(tr) {
    var x = tr && lite[tr.id];
    return x && actx && proj && x.sr === actx.sampleRate && x.pid === proj.id && x.sig === fzSig(tr) ? x : null;
  }
  // a track's sound from a file (FRZ-1) or prepared here (LITE-1): { buf, fz: { a, b } }, live playback only
  function liveFz(tr) {
    var b = fzBuf(tr);
    if (b) return { buf: b, fz: tr.fz };
    var x = liteBuf(tr);
    return x ? { lz: x, fz: x } : null;
  }
  function liteCap() { return (pmOn ? LITE_MB_PHONE : LITE_MB) * 1048576; }
  function liteBytes() {
    var n = 0;
    Object.keys(lite).forEach(function (k) { n += lite[k].bytes; });
    return n;
  }
  function liteGc() { Object.keys(lite).forEach(function (k) { if (!proj || lite[k].pid !== proj.id) delete lite[k]; }); }
  function underruns(s) {
    if (!s) return null;
    if (typeof s.underrunEvents === "number") return s.underrunEvents;
    if (typeof s.fallbackFramesEvents === "number") return s.fallbackFramesEvents;   // Chromium's playoutStats
    return null;
  }
  // the chains' timings while the meter or the watch listens (one callback for both)
  function perfHub() {
    if (!FX) return;
    FX.perf(pf || liteW ? function (key, m) {
      var x = { m: m, at: Date.now() };
      if (pf) pf.keys[key] = x;
      if (liteW) liteW.keys[key] = x;
    } : null);
  }
  // { track id: load % } of the chains heard in the last 1.5 s (take effects count for their track)
  function liteLoad(keys) {
    var now = Date.now(), per = {};
    Object.keys(keys || {}).forEach(function (k) {
      var x = keys[k], m = x.m;
      if (now - x.at > 1500 || !m.n || !m.budget) return;
      var tid = k.charAt(0) === "k" ? (C.find(data, "clips", k.slice(1)) || {}).t || "" : k;
      per[tid] = (per[tid] || 0) + m.sum / (m.n * m.budget) * 100;
    });
    return per;
  }
  function liteWatch(on) {
    if (liteW) { clearInterval(liteW.timer); liteW = null; }
    if (on && !recording && proj) liteW = { timer: setInterval(liteTick, 500), keys: {}, t0: Date.now(), armed: false, base: null, drops: 0, last: null, hot: 0 };
    perfHub();
  }
  function liteTick() {
    var w = liteW, a = actx;
    if (!w || !a || !playing || recording || liteBusy || a.state !== "running") { if (w) w.last = null; return; }
    var u = underruns(perfStats()), now = { c: a.currentTime, p: performance.now() / 1000 };
    if (!w.armed) {                                   // the first moments: the chains warm up
      if (Date.now() - w.t0 < 1500) return;
      w.armed = true; w.base = u; w.last = now; return;
    }
    if (u != null && w.base != null) w.drops = u - w.base;
    else if (w.last && (now.p - w.last.p) - (now.c - w.last.c) > 0.02) w.drops++;   // the audio clock fell behind the page's
    w.last = now;
    var ld = liteLoad(w.keys), total = 0;
    Object.keys(ld).forEach(function (k) { total += ld[k]; });
    w.hot = total >= LITE_HOT ? w.hot + 1 : 0;
    if (w.drops >= 3 || w.hot >= 4) liteBehind(ld, total);
  }
  // the tracks to prepare, heaviest first, until what stays live fits (all, without timings)
  function litePick(ld, total) {
    var trs = tracks(), aud = C.audibleIn(trs, C.routing(trs));
    var can = trs.filter(function (tr) {
      var cl = clipsOf(tr.id);
      return aud[tr.id] && !C.freezeBlock(trs, tr, cl) && !liveFz(tr) && !cl.some(function (c) { return !C.isMidi(c) && !c.mu && !buffers[c.s]; });
    });
    var weight = function (tr) {
      if (ld && ld[tr.id] != null) return ld[tr.id];
      var on = (tr.fx || []).filter(function (x) { return x.on; });
      return on.length + (FX.instrumentOf(tr.fx) ? 3 : 0);
    };
    can.sort(function (x, y) { return weight(y) - weight(x); });
    if (!(total > 0)) return can.map(function (tr) { return tr.id; });
    var left = total, out = [];
    can.forEach(function (tr) { if (left > LITE_FIT && (ld[tr.id] || 0) > 0) { out.push(tr.id); left -= ld[tr.id]; } });
    return out;
  }
  function liteBehind(ld, total) {
    if (!proj || liteAsked[proj.id]) return;
    liteAsked[proj.id] = 1;
    var ids = litePick(ld, total);
    if (!ids.length) { showToast(t("lite.none")); return; }
    if (prefs.lite) { liteRun(ids); return; }
    liteOffered = ids;
    $("lite-msg").textContent = t("lite.ask", { n: ids.length });
    $("lite-bar").hidden = false;
  }
  function liteBarOff() { $("lite-bar").hidden = true; liteOffered = []; }
  // one track through its whole chain, kept in memory → true when ready (false: it stays live)
  function litePrepare(tr, a, pid) {
    var sig = fzSig(tr), sr = a.sampleRate, id = tr.id;
    return fzRender(tr, sr).then(function (ch) {
      var now = C.find(data, "tracks", id);
      if (!now || !proj || proj.id !== pid || fzSig(now) !== sig) return false;
      var pk = litePack(ch[0], ch[1], sr);
      lite[id] = { pc: pk.pc, bytes: pk.bytes, a: pk.pc.length ? pk.pc[0].a : 0, b: ch[0].length / sr, sig: sig, sr: sr, pid: pid };
      return true;
    }, function () { return false; });
  }
  // PHONE-2 (Chris's phone test 2026-12-22: the last tracks of a 38-track song
  // found no memory left and played dry): the prepared sound is kept as 16-bit
  // pieces where it is not silent (a run under -90 dB longer than LITE_GAP
  // seconds is dropped), one channel when both are the same; each piece has
  // its own scale, so a sound louder than 0 dB is kept whole
  var LITE_GAP = 0.5, LITE_CHUNK = 2;
  function litePack(L, R, sr) {
    var floor = Math.pow(10, -90 / 20), gap = Math.round(LITE_GAP * sr), pc = [], bytes = 0, i = 0, n = L.length;
    while (i < n) {
      while (i < n && Math.abs(L[i]) < floor && Math.abs(R[i]) < floor) i++;
      if (i >= n) break;
      var s0 = i, quiet = 0;
      for (; i < n; i++) {
        if (Math.abs(L[i]) < floor && Math.abs(R[i]) < floor) { if (++quiet >= gap) { i++; break; } } else quiet = 0;
      }
      var e = i - quiet, peak = 0, mono = true;                 // i: just past the last quiet sample counted
      for (var j = s0; j < e; j++) {
        var l = Math.abs(L[j]), r = Math.abs(R[j]);
        if (l > peak) peak = l;
        if (r > peak) peak = r;
        if (mono && Math.abs(L[j] - R[j]) > 1e-7) mono = false;
      }
      var k = Math.max(1, peak), q = 32767 / k, chs = mono ? [L] : [L, R], out = [];
      chs.forEach(function (c) {
        var d = new Int16Array(e - s0);
        for (var m = 0; m < d.length; m++) d[m] = Math.round(c[s0 + m] * q);
        out.push(d);
      });
      pc.push({ a: s0 / sr, f: s0, n: e - s0, k: k, ch: out });
      bytes += (e - s0) * out.length * 2;
    }
    return { pc: pc, bytes: bytes };
  }
  // the pieces of a prepared track that start before the horizon, LITE_CHUNK
  // seconds at a time (made into sound only just before they play)
  function schedLite(a, n, ps, horizon, sources) {
    var x = n.lz, sr = x.sr, cur = ps.lz || (ps.lz = {}), when0 = ps.start + n.shift;
    var at = cur[n.id] != null ? cur[n.id] : Math.max(0, Math.floor(ps.from * sr)), endF = Math.ceil(ps.to * sr), step = Math.round(LITE_CHUNK * sr);
    while (at < endF) {
      var p = null;
      for (var i = 0; i < x.pc.length; i++) { if (x.pc[i].f + x.pc[i].n > at) { p = x.pc[i]; break; } }
      if (!p) { at = endF; break; }
      if (at < p.f) at = p.f;
      if (at >= endF) break;
      var when = when0 + (at / sr - ps.from);
      if (when >= horizon) break;
      var len = Math.min(step, p.f + p.n - at, endF - at);
      if (when + len / sr > a.currentTime) {
        var buf = a.createBuffer(p.ch.length, len, sr), k = p.k / 32767;
        for (var c = 0; c < p.ch.length; c++) {
          var d = buf.getChannelData(c), src = p.ch[c], o = at - p.f;
          for (var m = 0; m < len; m++) d[m] = src[o + m] * k;
        }
        var sn = a.createBufferSource(), late = Math.max(0, a.currentTime - when);
        sn.buffer = buf; sn.connect(n.input);
        sn.start(when + late, late, len / sr - late);
        if (sources) sources.push({ stop: function () { try { this.sn.stop(); } catch (e) {} }, disconnect: function () { try { this.sn.disconnect(); } catch (e) {} }, sn: sn, end: when + len / sr });
      }
      at += len;
    }
    cur[n.id] = at;
  }
  // renders the tracks one after another (the song pauses, then plays on from where it was)
  function liteRun(ids) {
    var a = audio();
    liteBarOff();
    if (!a || !proj || liteBusy || !ids || !ids.length) return Promise.resolve(0);
    var pid = proj.id, sr = a.sampleRate, from = playing ? position() : null, made = 0, full = false;
    liteBusy = true;
    if (playing) pause();
    function step(i) {
      if (i >= ids.length || full || !proj || proj.id !== pid) return Promise.resolve();
      var tr = C.find(data, "tracks", ids[i]);
      if (!tr || liveFz(tr)) return step(i + 1);
      if (liteBytes() > liteCap()) { full = true; showToast(t("lite.mem")); return Promise.resolve(); }
      showToast(t("lite.busy", { i: i + 1, n: ids.length, name: trLabel(tr) }));
      return litePrepare(tr, a, pid).then(function (ok) { if (ok) made++; return step(i + 1); });
    }
    return step(0).then(function () {
      liteBusy = false;
      if (!full) showToast(t(made ? "lite.done" : "lite.fail", { n: made }));
      if (pf) renderPerf();
      if (made && from != null && proj && proj.id === pid && !playing && !recording) { playhead = from; play(from); }
      return made;
    });
  }
  // from the meter or the action list: what the meter measured, else every track that can be prepared
  function liteNow() {
    var ids = litePick(pf ? liteLoad(pf.keys) : liteW ? liteLoad(liteW.keys) : null, (function () {
      var ld = pf ? liteLoad(pf.keys) : liteW ? liteLoad(liteW.keys) : {}, n = 0;
      Object.keys(ld).forEach(function (k) { n += ld[k]; });
      return n;
    })());
    if (!ids.length) { showToast(t("lite.ready")); return false; }
    liteRun(ids);
    return true;
  }
  function liteOff() {
    lite = {}; liteAsked = {};
    liteBarOff();
    showToast(t("lite.liveAgain"));
    if (pf) renderPerf();
    replayIfPlaying();
  }

  // ---------- PHONE-1: phone mode (Chris 2026-12-21) ----------
  // Chris's Android phone plays a clean chord as long as the context has no
  // AudioWorklet; with one, even an empty one, the sound has gaps whatever
  // the buffer (the test of 2026-12-21: 0 dropouts without, gaps and half
  // the level with). Every Studio effect is an AudioWorklet, so in phone mode
  // the live context never loads one: before a song plays, every heard track
  // with effects is prepared (LITE-1's render, in memory on this device) and
  // plays from that sound; faders, pan, mute, solo, sends and automation of
  // volume and pan stay live. What cannot be prepared (a folder's effects,
  // sidechains, the master's effects, Bridge plugins) plays without its
  // effects, and Studio says so once per song. On by itself on a touch
  // screen without a fine pointer; Studio settings can turn it on or off for
  // this device (from the next time Studio opens). Exports, freezing and
  // measuring render offline, as before.
  var pmOn = null, pmJob = 0, pmWarned = {};
  function touchOnly() {
    try { return !!(window.matchMedia && matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches); } catch (e) { return false; }
  }
  function phoneMode() { return prefs.pm === true || (prefs.pm !== false && touchOnly()); }
  function hasFx(list) { return (list || []).some(function (x) { return x.on; }); }
  // the heard tracks whose effects are not prepared yet → { ids: [...], dry: [names] }
  function pmNeed() {
    var trs = tracks(), aud = C.audibleIn(trs, C.routing(trs)), ids = [], dry = [];
    trs.forEach(function (tr) {
      if (!aud[tr.id] || liveFz(tr)) return;
      var cl = clipsOf(tr.id), takes = cl.some(function (c) { return !C.isMidi(c) && !c.mu && hasFx(c.fx); });
      if (!hasFx(tr.fx) && !takes) return;
      var why = C.freezeBlock(trs, tr, cl);
      if (why === "empty") return;
      if (why || cl.some(function (c) { return !C.isMidi(c) && !c.mu && !buffers[c.s]; })) { dry.push(trLabel(tr)); return; }
      ids.push(tr.id);
    });
    if (hasFx(proj.fx)) dry.push(t("f.master"));
    return { ids: ids, dry: dry };
  }
  // prepares what play() needs, then plays; Stop (or another play) cancels
  function pmPrep(ids, then) {
    var a = audio(), pid = proj.id, my = pmJob, made = 0;
    function step(i) {
      if (my !== pmJob || !proj || proj.id !== pid) return Promise.resolve(false);
      if (i >= ids.length) return Promise.resolve(true);
      var tr = C.find(data, "tracks", ids[i]);
      if (!tr || liveFz(tr)) return step(i + 1);
      if (liteBytes() > liteCap()) {                    // PHONE-2: say which ones play without their effects
        showToast(t("pm.mem", { list: ids.slice(i).map(function (x) { var o = C.find(data, "tracks", x); return o ? trLabel(o) : ""; }).filter(Boolean).join(", ") }));
        return Promise.resolve(true);
      }
      showToast(t("pm.busy", { i: i + 1, n: ids.length, name: trLabel(tr) }));
      live(t("pm.busy", { i: i + 1, n: ids.length, name: trLabel(tr) }));
      return litePrepare(tr, a, pid).then(function (ok) {
        if (ok) made++; else if (my === pmJob) showToast(t("pm.fail", { name: trLabel(tr) }));
        return step(i + 1);
      });
    }
    liteBusy = true;
    return step(0).then(function (go) {
      liteBusy = false;
      if (pf) renderPerf();
      if (go && my === pmJob && proj && proj.id === pid && !playing && !recording) then();
      return made;
    });
  }
  // before play: the plugins open and the first moments rendered → true, or false (the slots are skipped)
  function blPrime(from, sr, to, loop) {
    return blLoad().then(function () { return blBridge(); }).then(function () {
      if (!BL.slots().length) return false;
      return BL.prime(from, sr, to, loop);
    }).then(function (ok) { return ok === true; }, function (e) {
      var names = tracks().map(function (tr) { var b = C.bridgeSlot(tr.fx); return b ? b.x.br.n : ""; }).filter(Boolean).join(", ");
      if (!blWarned[names]) { blWarned[names] = 1; showToast(t(e && e.message === "pair" ? "bl.pair" : "bl.off", { name: names })); }
      return false;
    });
  }
  // the export: every live slot rendered over r (null when there are none)
  function blRender(r, rate, only) {
    var trs = tracks(), rt = C.routing(trs);       // only the slots this render hears (as buildTracks)
    var aud = C.audibleIn(only ? trs.map(function (x) { return Object.assign({}, x, { solo: x.id === only, mute: x.id === only ? false : x.mute }); }) : trs, rt);
    var want = function (tr) { return !!aud[tr.id]; };
    if (!trs.some(function (tr) { return !!C.bridgeSlot(tr.fx) && want(tr); })) return Promise.resolve(null);
    var failed = [], bridged = false;
    // BUG D8 (2026-12-07): a plugin that fails is left out, never the whole export
    return blLoad().then(function () { return blBridge(); }).then(function () {
      bridged = true;
      return BL.renderRange(r, rate, function (name) { failed.push(name); }, want);
    }).then(function (out) {
      if (failed.length) showToast(t("bl.failExport", { name: failed.filter(Boolean).join(", ") }));
      return out;
    }, function () {
      showToast(t(bridged ? "bl.failExport" : "bl.offExport", { name: "orOS Bridge" }));
      return null;
    });
  }
  var blBusyTimer = 0;
  function blStatus(on) {
    clearTimeout(blBusyTimer);
    if (on) blBusyTimer = setTimeout(function () { live(t("bl.preparing")); }, 400);
  }
  // the plugin's window (the FX dialog's button)
  function blWindow(key, u) {
    var tr = C.find(data, "tracks", key), x = tr && tr.fx.filter(function (y) { return y.u === u; })[0];
    if (!x || !x.br) return;
    var a = audio();
    blLoad().then(function () { return blBridge(); }).then(function () {
      return BL.openWindow(x, a ? a.sampleRate : BR_RATE);
    }).then(null, function (e) { showToast(t(e && e.message === "pair" ? "bl.pair" : "bl.off", { name: x.br.n })); });
  }
  function blState(key, u) {
    var tr = C.find(data, "tracks", key), b = tr && C.bridgeSlot(tr.fx);
    if (!tr) return "";
    if (b && b.x.u !== u) return t("bl.second");
    if (BL && BL.active(tr.id)) return t("bl.live");
    return t("bl.hint");
  }
  // the dialog "Your plugins": the picked plugin into the track's chain, live
  function brAddLive() {
    if (rppOff()) return;                         // RT1: Bridge plugins are Studio's own
    var p = brPicked(), tr = brTr();
    if (!p || !tr) return;
    if (tr.br) { brStatus(t("bl.frozen")); return; }
    if (tr.fx.length >= C.MAX_FX) { brStatus(t("fx.max", { n: C.MAX_FX })); return; }
    if (p.instrument && !isInst(tr)) { brStatus(t("bl.instAudio")); return; }
    var it = { u: C.newId("f", Math.random), id: C.BRIDGE_FX, on: true, s: {}, br: { p: p.id, n: p.name } };
    if (p.instrument) it.br.i = 1;
    var items = tr.fx.slice();
    if (p.instrument) {                       // the instrument goes after the MIDI effects, in place of a NULL one
      var mid = items.filter(function (x) { return FX.isMidiFx(x.id); }), rest = items.filter(function (x) { return !FX.isMidiFx(x.id) && !FX.isInstrument(x.id) && !(x.br && x.br.i === 1); });
      items = mid.concat([it], rest);
    } else items.push(it);
    var keepState = brOpen && brOpen.id === p.id ? brOpen.h : 0;
    (keepState ? BRG.state(keepState).then(function (b64) { return b64 ? blHost().writeState(it.u, b64) : null; }, function () {}) : Promise.resolve()).then(function () {
      setTrack(tr.id, { fx: C.normFx(items) });
      hideDlg("br-dlg");
      showToast(t("bl.added", { name: p.name }));
    });
  }

  var BRG = null, BR_RATE = 48000, BR_BLOCK = 4096, BR_TAIL = 2, BR_MAX_TAIL = 10;
  var BR_DIR = "/internal/Studio/bridge";
  var brTrack = "", brOpen = null, brList = [], brBusy = false, brEditors = false;
  function brTr() { return C.find(data, "tracks", brTrack); }
  // the track whose sound goes through the plugin
  function brSource(tr) { return tr && tr.br ? C.find(data, "tracks", tr.br.from) : tr; }
  function brStatus(text) { $("br-status").textContent = text || ""; }
  function brShow(which) {
    ["off", "pair", "on"].forEach(function (k) { $("br-" + k).hidden = k !== which; });
    brSetBusy(brBusy);
  }
  function brSetBusy(on) {
    brBusy = on;
    ["br-connect", "br-pair-go", "br-scan", "br-window", "br-freeze", "br-live", "br-plugin"].forEach(function (id) { $(id).disabled = on; });
    if (!on) $("br-window").hidden = !brEditors;
  }
  function brClose() {
    if (brOpen && BRG) { BRG.close(brOpen.h); brOpen = null; }
  }
  // bridge.js is loaded the first time the dialog opens (first-open budget)
  var brP = null;
  function brLib() {
    if (BRG) return Promise.resolve(BRG);
    if (!brP) {
      brP = new Promise(function (ok, fail) {
        var s = document.createElement("script");
        s.src = "bridge.js?v=" + VER;
        s.onload = function () { if (window.StudioBridge) ok(window.StudioBridge); else fail(new Error("bridge")); };
        s.onerror = function () { fail(new Error("bridge")); };
        document.head.appendChild(s);
      }).then(function (b) { BRG = b; BRG.on(brEvent); return b; });
      brP.catch(function () { brP = null; });
    }
    return brP;
  }
  function brEvent(ev) {
    if (ev.event === "hello") { brEditors = ev.editors === true; if (!brBusy) $("br-window").hidden = !brEditors; }
    else if (ev.event === "levels") ioLevels(ev);
    else if (ev.event === "closed") {
      if (ioRec) ioFail(t("io.noBridge"));
      ioTest = false;
      brOpen = null;
      if ($("br-dlg").open) { brSetBusy(false); brShow("off"); brStatus(t("br.lost")); }
    }
  }
  function openBridge(tid) {
    brTrack = tid;
    brStatus(t("br.connecting"));
    brShow("");
    showDlg("br-dlg");
    brLib().then(brConnect, function () { brShow("off"); brStatus(t("br.lost")); });
  }
  function brConnect() {
    brSetBusy(true);
    BRG.connect().then(function (r) {
      brSetBusy(false);
      if (r === "pair") {
        $("br-code").value = "";
        brShow("pair");
        brStatus("");
        return BRG.pair().then(function () { $("br-code").focus(); });
      }
      brShow("on");
      return brLoad(false);
    }).then(null, function () { brSetBusy(false); brShow("off"); brStatus(""); });
  }
  function brSendCode() {
    var code = $("br-code").value.replace(/\D/g, "");
    if (code.length !== 6) { brStatus(t("br.badCode")); return; }
    brSetBusy(true);
    BRG.sendCode(code).then(function () {
      brSetBusy(false);
      brShow("on");
      return brLoad(false);
    }, function () {
      brSetBusy(false);
      brStatus(t("br.badCode"));
      return BRG.pair().then(null, function () {});
    });
  }
  // fills the plugin list (a scan when asked, or when nothing is known yet)
  function brLoad(scan) {
    brSetBusy(true);
    if (scan) brStatus(t("br.scanning"));
    return (scan ? BRG.scan() : BRG.list()).then(function (list) {
      if (!list.length && !scan) return brLoad(true);
      brList = list;
      brSetBusy(false);
      brFill();
    }, function () { brSetBusy(false); brStatus(t("br.lost")); });
  }
  function brFill() {
    var tr = brTr(), src = brSource(tr), sel = $("br-plugin"), inst = isInst(src);
    sel.innerHTML = "";
    var want = tr && tr.br ? tr.br.id : tr && tr.lv ? tr.lv.id : (brOpen ? brOpen.id : "");
    [["br.instruments", true], ["br.effects", false]].forEach(function (g) {
      if (g[1] && !inst) return;                 // an audio track has no notes to play
      var items = brList.filter(function (p) { return p.instrument === g[1]; });
      if (!items.length) return;
      var og = document.createElement("optgroup");
      og.label = t(g[0]);
      items.forEach(function (p) {
        var o = el("option", "", p.name + (p.vendor ? " · " + p.vendor : "") + " (" + (p.format === "clap" ? "CLAP" : "VST3") + ")");
        o.value = p.id;
        og.appendChild(o);
      });
      sel.appendChild(og);
    });
    if (want && brList.some(function (p) { return p.id === want; })) sel.value = want;
    var any = sel.querySelectorAll("option").length > 0;
    $("br-window").disabled = $("br-freeze").disabled = $("br-live").disabled = !any;
    brStatus(any ? (tr && tr.br ? t("br.again", { name: tr.br.name }) : t("br.hint")) : t("br.none"));
  }
  function brPicked() { var id = $("br-plugin").value; return brList.filter(function (p) { return p.id === id; })[0] || null; }
  // the picked plugin, open on the bridge (with the frozen track's sound when it is the same plugin)
  function brEnsure() {
    var p = brPicked(), tr = brTr();
    if (!p) return Promise.reject(new Error("none"));
    if (brOpen && brOpen.id === p.id) return Promise.resolve(brOpen);
    brClose();
    brStatus(t("br.opening", { name: p.name }));
    return BRG.open(p.id, BR_RATE, BR_BLOCK).then(function (j) {
      brOpen = { id: p.id, name: p.name, h: j.h, instrument: j.instrument === true || p.instrument, latency: j.latency | 0 };
      return ioTrackState(tr, p.id).then(function (b64) { return b64 ? BRG.setState(brOpen.h, b64) : null; })
        .then(function () { return brOpen; }, function () { return brOpen; });   // a lost state: the plugin's own sound
    }).then(function (o) { brStatus(""); return o; });
  }
  function brWindow() {
    brSetBusy(true);
    brEnsure().then(function (o) { return BRG.editor(o.h); }).then(function () { brSetBusy(false); },
      function () { brSetBusy(false); brStatus(t("br.fail")); });
  }
  // The source track's dry sound, from 0 to its end: [L, R] Float32Arrays
  function brDry(src, end) {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return Promise.reject(new Error("noaudio"));
    var len = Math.ceil(end * BR_RATE), oc = new OAC(2, len, BR_RATE), sp = smpOf(src);
    return (sp ? SND.ensure(audio() || oc, [sp]) : Promise.resolve()).then(function () {
      var out = oc.createGain();
      out.connect(oc.destination);
      clipsOf(src.id).forEach(function (c) { if (!C.isMidi(c)) scheduleClip(oc, c, 0, end, 0, out, null); });
      var n = { id: src.id, nx: false, input: out, inst: instOf(src), smp: sp };
      passNotes(0, end).forEach(function (q) { if (q.t === src.id) scheduleNote(oc, q, 0, 0, n, null); });
      var p = oc.startRendering();
      if (!p || typeof p.then !== "function") p = new Promise(function (res) { oc.oncomplete = function (e) { res(e.renderedBuffer); }; });
      return p;
    }).then(function (b) { return [b.getChannelData(0), b.getChannelData(1)]; });
  }
  // the source track's notes as MIDI (channel 1), note-offs first on a shared frame
  function brEvents(src, end) {
    var ev = [];
    passNotes(0, end).forEach(function (q) {
      var v = Math.min(127, Math.round(q.v * q.g));
      if (q.t !== src.id || v < 1) return;
      var on = Math.round(q.at * BR_RATE), off = Math.max(on + 1, Math.round(q.end * BR_RATE));
      ev.push([on, 0x90, q.p, v], [off, 0x80, q.p, 0]);
    });
    return ev.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
  }
  // frames after `keep` that are below -100 dB are cut
  function brTrim(chans, keep) {
    var n = chans[0].length;
    while (n > keep && chans.every(function (c) { return Math.abs(c[n - 1]) < 1e-5; })) n--;
    return chans.map(function (c) { return c.subarray(0, n); });
  }
  function brFreeze() {
    var tr = brTr(), src = brSource(tr), fs = fsApi(), a = audio();
    if (!tr || !proj) return;
    if (!src) { brStatus(t("br.gone")); return; }
    if (!fs) { brStatus(t("toast.noDisk")); return; }
    if (nxOf(src)) { brStatus(t("br.nx")); return; }
    var clips = clipsOf(src.id), end = clips.reduce(function (m, c) { return Math.max(m, C.clipEnd(c)); }, 0);
    if (end < C.MIN_LEN) { brStatus(t("br.empty")); return; }
    if (clips.some(function (c) { return !C.isMidi(c) && !buffers[c.s]; })) { brStatus(t("toast.missing")); return; }
    if (!a) { brStatus(t("toast.noAudio")); return; }
    var o, len = Math.ceil(end * BR_RATE), plugin;
    brSetBusy(true);
    brEnsure().then(function (x) {
      o = x; plugin = { id: o.id, name: o.name };
      return BRG.info(o.h);
    }).then(function (inf) {
      var tail = inf.tail > 0 ? Math.min(inf.tail, BR_MAX_TAIL * BR_RATE) : BR_TAIL * BR_RATE;
      o.latency = inf.latency | 0;
      return BRG.reset(o.h).then(function () { return o.instrument ? [] : brDry(src, end); }).then(function (input) {
        brStatus(t("br.rendering", { n: 0 }));
        return BRG.renderAll(o.h, input, o.instrument ? brEvents(src, end) : [], len + tail, o.latency, BR_BLOCK,
          function (x) { brStatus(t("br.rendering", { n: Math.floor(x * 100) })); });
      });
    }).then(function (outs) {
      if (!outs.length) throw new Error("silent");
      var chans = brTrim([outs[0], outs[1] || outs[0]], len);
      return BRG.state(o.h).then(function (st) { return brKeep(tr, src, plugin, chans, st); });
    }).then(function (name) {
      brSetBusy(false);
      brStatus("");
      hideDlg("br-dlg");
      showToast(t("br.done", { name: name }));
    }, function (e) {
      brSetBusy(false);
      brStatus(e && e.message === "noaudio" ? t("toast.noAudio") : t("br.fail"));
    });
  }
  // The render becomes a source on the disk and a clip at 0: on the
  // frozen track again, or on a new track after the source (muted then).
  function brKeep(tr, src, plugin, chans, st) {
    var fs = fsApi(), a = audio(), before = snapshot();
    var buf = a.createBuffer(2, chans[0].length, BR_RATE);
    buf.getChannelData(0).set(chans[0]); buf.getChannelData(1).set(chans[1]);
    var dest = tr.br ? tr : null, name = C.clipLine(src.name + " · " + plugin.name, C.MAX_NAME);
    if (!dest && tracks().length >= C.MAX_TRACKS) throw new Error("full");
    var blob = new Blob([C.wavBytes(chans, BR_RATE, 24)], { type: "audio/wav" });
    return addSource(name + ".wav", "wav", blob, buf, null).then(function (s) {
      var mix = {};
      if (!dest) {                               // a new track hears what the source's fader and effects did
        dest = addTrack(name);
        if (!dest) throw new Error("full");
        mix = { vol: src.vol, pan: src.pan, fx: src.fx, auto: src.auto };
        put("tracks", Object.assign({}, src, { mute: true }));
      }
      var path = BR_DIR + "/" + dest.id + ".txt";
      return Promise.resolve(fs.mkdir ? fs.mkdir(BR_DIR) : null).then(function () {
        return st ? fs.writeBlob(path, new Blob([st], { type: "text/plain" })) : null;
      }).then(function () {
        C.allClipsOfTrack(data, dest.id).forEach(function (c) { remove("clips", c.id); });
        put("tracks", C.normTrack(Object.assign({}, C.find(data, "tracks", dest.id), mix,
          { br: { id: plugin.id, name: plugin.name, st: st ? path : "", from: src.id } })));
        put("clips", C.normClip({ id: C.newId("c", Math.random), m: 0, p: proj.id, t: dest.id, s: s.id, at: 0, off: 0, len: buf.duration }));
        selTrack = dest.id;
        undoStack.push(before); redoStack = [];
        changed();
        return name;
      });
    });
  }
  function openSmpList() {
    showDlg("smp-dlg");
    renderSmpList();
  }

  // the sample instruments the song's tracks play, as credit lines
  function smpCredits() {
    var seen = {}, out = [];
    projSmps().forEach(function (id) {
      var e = SND.find(id);
      if (!e || seen[id]) return;
      seen[id] = 1;
      var k = ["cc0", "by", "by-sa", "pd"].indexOf(e.lic) >= 0 ? e.lic : "other";
      var lic = { k: k, title: t("smp.credit", { name: packName(e) }) };
      if (e.by) lic.by = e.by;
      if (e.url) lic.url = e.url;
      out.push({ id: id, name: e.name, lic: lic, credit: k !== "cc0" && k !== "pd" });
    });
    return out;
  }
  function renderCredits() {
    var list = proj ? C.credits(data, proj.id).concat(smpCredits()) : [], txt = creditsText(list);
    $("export-cr-sec").hidden = !txt;
    $("export-cr").value = txt;
    $("export-cr-hint").textContent = list.some(function (x) { return x.credit; }) ? t("cr.hint") : t("cr.hintAll");
  }
  function copyCredits() {
    var txt = $("export-cr").value, done = function () { showToast(t("cr.copied")); };
    var fallback = function () { var a = $("export-cr"); a.focus(); a.select(); try { if (document.execCommand("copy")) done(); } catch (e) {} };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, fallback);
    else fallback();
  }
  function saveCredits() {
    var txt = $("export-cr").value;
    if (!txt) return;
    saveBlob(new Blob([txt + "\n"], { type: "text/plain" }), C.fileName(((proj && proj.name) || t("proj.untitled")) + " " + t("cr.sec"), "txt"), "text/plain", t("cr.sec"), ".txt");
  }
  // The song from r.a to r.b as it is heard (effects, master), at `rate`:
  // → [L, R] Float32Arrays. The effects' delay is rendered too and cut
  // from the start. Every instrument is downloaded first: a render never
  // falls back to the built-in sound.
  // D10: dry (stems without effects) plays every chain as dryFx and no
  // take or master effects.
  // P5: a render keeps the computer awake (Quick settings › Keep awake ›
  // While a long job runs); the shell lets go a little after the last part.
  function awakeJob() {
    try { var Q = window.parent !== window && window.parent.orosQS; if (Q && typeof Q.job === "function") return Q.job("studio", window); } catch (e) {}
    return function () {};
  }
  function renderMix(r, rate, only, dry) {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) return Promise.reject(new Error("noaudio"));
    var done = awakeJob();
    return renderMixRun(r, rate, only, dry).then(function (x) { done(); return x; }, function (e) { done(); throw e; });
  }
  function renderMixRun(r, rate, only, dry) {
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;   // renderMix's own OAC is not in scope here
    if (!OAC) return Promise.reject(new Error("noaudio"));
    var clips = projClips(), oc, chains = dry ? dryTracks().map(function (tr) { return tr.fx; }) : fxChains(), skip = 0, len = Math.ceil((r.b - r.a) * rate), brOut = null;
    return FX.preparePage(chains).then(function () { return ensureStretch(true); }).then(function () {
      return dry ? null : blRender(r, rate, only).then(function (x) { brOut = x; });    // D8: your plugins, through orOS Bridge
    }).then(function () {
      var trs = dry ? dryTracks() : tracks(), lat = {};     // the slowest way to the master, folders included
      trs.forEach(function (tr) { lat[tr.id] = !dry && fzBuf(tr) ? 0 : FX.chainLatency(tr.fx, rate); });
      skip = C.paths(trs, C.routing(trs), lat).max + (dry ? 0 : FX.chainLatency(proj.fx, rate));
      oc = new OAC(2, len + skip, rate);
      return FX.ensure(oc, chains);
    }).then(function () {
      return SND.ensure(audio() || oc, projSmps()).then(null, function () { showToast(t("smp.exportFail")); throw new Error("smp"); });
    }).then(function () {
      var master = oc.createGain(); master.gain.value = C.dbToGain(proj.vol);
      var nodes = {}, notes = withCc(passNotes(r.a, r.b), r.a, r.b);
      // the chains get their transport (and a NULL instrument its notes) up front
      var late = buildTracks(oc, master, nodes, true, function (tr, shift, clip) {
        var ev = [];
        if (tr && nxOf(tr)) notes.forEach(function (q) { if (q.t === tr.id) ev = ev.concat(noteMidi(q, r.a, shift, 0)); });
        return { times: [Object.assign({ at: shift }, clip ? clipTransport(clip, r.a) : transport(r.a))], midi: ev.length ? ev : null };
      }, only, dry, brOut) / rate;
      routeMaster(oc, master, oc.destination, true, nodes, { times: [Object.assign({ at: late }, transport(r.a))] }, dry);
      schedAuto(oc, nodes, r.a, r.b, 0, true);
      clips.forEach(function (c) { var n = nodes[c.t]; if (n && !n.br && !C.isMidi(c)) scheduleClip(oc, c, r.a, r.b, n.shift, n.input, null, n.takes); });
      notes.forEach(function (q) { var n = nodes[q.t]; if (n && !n.br && !n.nx) scheduleNote(oc, q, r.a, n.shift, n, null); });
      Object.keys(nodes).forEach(function (id) {                     // FRZ-1: the frozen tracks' sound
        var n = nodes[id];
        if (n.fz && n.fzr) schedFrozen(oc, n, n.fz, n.fzr, r.a, r.b, n.shift, null);
      });
      Object.keys(brOut || {}).forEach(function (tid) {             // D8: what the plugin made, into the rest of the chain
        var n = nodes[tid], ch = brOut[tid];
        if (!n || !n.br || !ch || !ch[0].length) return;
        var b = oc.createBuffer(2, ch[0].length, rate), sn = oc.createBufferSource();
        b.getChannelData(0).set(ch[0]); b.getChannelData(1).set(ch[1]);
        sn.buffer = b; sn.connect(n.input); sn.start(n.shift);
      });
      var p = oc.startRendering();
      if (p && typeof p.then === "function") return p;
      return new Promise(function (res) { oc.oncomplete = function (e) { res(e.renderedBuffer); }; });
    }).then(function (out) { return [out.getChannelData(0).subarray(skip, skip + len), out.getChannelData(1).subarray(skip, skip + len)]; });
  }
  // A mix in parts (C.partPlan: one part up to an hour, five-minute parts
  // past it, so three hours never sit in memory whole): onPart(chans, off,
  // i, n) gets each part's samples in turn and may return a Promise.
  // progress(i, n) is told before each part of a long mix is rendered.
  function mixParts(r, rate, onPart, progress) {
    var plan = C.partPlan(r, rate), tail = null, i = 0;
    var next = function () {
      if (i >= plan.length) return Promise.resolve();
      var p = plan[i];
      if (plan.length > 1 && progress) progress(i + 1, plan.length);
      return renderMix({ a: p.a, b: p.b }, rate).then(function (chans) {
        var j = plan.length > 1 ? C.joinPart(chans, p, tail) : { out: chans, tail: null };
        tail = j.tail;
        i++;
        return onPart(j.out, p.off, i, plan.length);
      }).then(next);
    };
    return next();
  }
  function mixLong(r, rate) { return C.partPlan(r, rate).length > 1; }
  // a streaming MP3 encoder: encode what has arrived, a slice at a time (the page stays responsive)
  // SX1: the MP3's tags for Gate's export: the title, and with chapters on
  // the markers inside the range r as ID3 chapters (CHAP + CTOC, podcast.js
  // chapters: one from the start when the first marker is later)
  function mp3Opts(title, r, mo) {
    var PC = window.StudioPodcast;
    if (!mo.chapters || !PC || !E.id3v24) return { title: title };
    var mk = PC.normMarkers(proj && proj.mk).filter(function (x) { return x.t >= r.a - 0.001 && x.t < r.b; })
      .map(function (x) { return { id: x.id, t: Math.max(0, x.t - r.a), n: x.n }; });
    var chs = PC.chapters(mk, r.b - r.a, t("pod.intro"));
    var tags = { title: title, length: Math.round((r.b - r.a) * 1000) };
    if (chs.length) tags.chapters = chs.map(function (c, i) { return { id: "ch" + i, start: Math.round(c.start * 1000), end: Math.round(c.end * 1000), title: c.title || String(i + 1) }; });
    return { title: title, tags: tags };
  }
  // SX4 (Open Mind Radio 2026-12-22): a page that is not on screen (orOS in
  // the tray, a window behind others) gets its timers slowed to one a
  // second and later one a minute, so an encode stepped by setTimeout
  // nearly stops; there the next step comes through a MessageChannel,
  // which the browser does not slow (as gate.js GATE-PIPE-BG)
  var soonCh = null, soonQ = [];
  function soon(fn) {
    if (typeof document === "undefined" || !document.hidden || typeof MessageChannel !== "function") { setTimeout(fn, 0); return; }
    if (!soonCh) {
      soonCh = new MessageChannel();
      soonCh.port1.onmessage = function () { var f = soonQ.shift(); if (f) f(); };
    }
    soonQ.push(fn);
    soonCh.port2.postMessage(0);
  }
  function drainMp3(enc, pct) {
    return new Promise(function (res, rej) {
      var step = function () {
        try {
          var before = enc.done, end = enc.step(60);
          if (end || enc.done === before) { res(end); return; }
        } catch (e) { rej(e); return; }
        if (pct) pct(enc.progress());
        soon(step);
      };
      step();
    });
  }
  // BUG D8 2: why the last export made nothing, a short code for Gate's save_failed.why
  var exportWhy = "";
  function whyOf(e) { var m = e && e.message; return m === "noaudio" ? "noAudio" : m === "smp" ? "instrument" : "render"; }
  function exportBusy(on) { ["export-go", "export-music", "export-lyrics", "export-ring", "export-send"].forEach(function (id) { $(id).disabled = on; }); }
  // dest "music": the file goes onto the orOS disk under /internal/Music
  // and plays in Music ("lyrics": opens in Lyric Sync instead);
  // otherwise the save dialog, as always.
  // GX-3: dest "capture" (the export step) hands { name, blob } or null to
  // cb instead of saving, in fmtWant (wav, mp3, opus) when given
  // bitsWant: 16 or 24 for WAV and FLAC (Gate's export step), else the dialog's
  // SX1: mo (Gate's export step, mp3 only) = { kbps, mono, chapters }
  function doExport(dest, fmtWant, cb, rg, bitsWant, mo) {
    mo = mo || {};
    var give = function (x) { if (typeof cb === "function") { var f = cb; cb = null; f(x); } };
    var reg = rg || (dest !== "capture" ? exportRg : null);
    var clips = projClips(), r = reg ? { a: reg.a, b: reg.b } : C.exportRange(proj, clips);
    exportWhy = "";
    if (r.b - r.a < C.MIN_LEN) { exportWhy = "empty"; showToast(t("export.empty")); give(null); return; }
    if (clips.some(function (c) { return !C.isMidi(c) && C.clipEnd(c) > r.a && c.at < r.b && !buffers[c.s]; })) { exportWhy = "missingSounds"; showToast(t("toast.missing")); give(null); return; }
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC) { exportWhy = "noAudio"; showToast(t("toast.noAudio")); give(null); return; }
    var want = /^(wav|flac|mp3|opus)$/.test(fmtWant || "") ? fmtWant : prefs.fmt;
    var bits = bitsWant === 16 || bitsWant === 24 ? bitsWant : prefs.bits;
    var fmt = want === "opus" && opusOk === false ? "wav" : want;
    var rate = fmt === "opus" ? 48000 : prefs.rate;
    var fail = function (e) { exportWhy = whyOf(e); exportBusy(false); $("export-status").textContent = ""; showToast(t(e && e.message === "noaudio" ? "toast.noAudio" : "toast.exportFail")); give(null); };
    var title = (proj.name || t("proj.untitled")) + (reg && reg.n ? " " + reg.n : "");
    var kbps = fmt === "mp3" && E.MP3_KBPS.indexOf(mo.kbps) > 0 ? mo.kbps : prefs.kbps;
    var mp3o = fmt === "mp3" ? mp3Opts(title, r, mo) : { title: title };
    if (mixLong(r, rate)) { exportLong(dest, r, fmt, rate, title, give, bits, { kbps: kbps, opts: mp3o, mono: fmt === "mp3" && mo.mono }); return; }
    $("export-status").textContent = t("export.busy");
    exportBusy(true);
    renderMix(r, rate).then(function (chans) { done(chans); }, fail);
    var done = function (chans) {
      var finish = function (bytes, mime, ext, desc) {
        exportBusy(false);
        $("export-status").textContent = "";
        hideDlg("export-dlg");
        if (dest === "capture") give({ name: C.fileName(title, ext), blob: new Blob([bytes], { type: mime }) });
        else if (dest === "send") sendMix(new Blob([bytes], { type: mime }), C.fileName(title, ext));
        else if (dest === "music" || dest === "lyrics") addToMusic(new Blob([bytes], { type: mime }), C.fileName(title, ext), dest === "lyrics" ? title : null);
        else saveBlob(new Blob([bytes], { type: mime }), C.fileName(title, ext), mime, desc, "." + ext);
      };
      var broke = function () { exportWhy = "encode"; exportBusy(false); $("export-status").textContent = ""; showToast(t("toast.exportFail")); give(null); };
      var pct = function (x) { $("export-status").textContent = t("export.encoding", { n: Math.floor(x * 100) }); };
      if (fmt === "mp3") {
        var enc;
        try { enc = new E.Mp3Encoder(mo.mono ? [monoOf(chans)] : chans, rate, kbps, mp3o); } catch (e) { broke(); return; }
        var step = function () {                   // a slice at a time, so the page stays responsive
          try {
            if (enc.step(60)) { finish(enc.bytes(), "audio/mpeg", "mp3", "MP3"); return; }
          } catch (e) { broke(); return; }
          pct(enc.progress());
          soon(step);
        };
        pct(0);
        soon(step);
      } else if (fmt === "opus") {
        pct(0);
        E.encodeOpus([new Float32Array(chans[0]), new Float32Array(chans[1])], prefs.okbps, { title: title, onProgress: pct })
          .then(function (bytes) { finish(bytes, "audio/ogg", "opus", "Opus"); }, broke);
      } else if (fmt === "flac") {
        // thelakia-3 (Chris 2026-12-07): lossless at about half a WAV's size
        pct(0);
        flacLoad().then(function (FL) {
          var enc;
          try { enc = new FL.Encoder(chans, rate, bits, { title: title }); } catch (e) { broke(); return; }
          var step = function () {
            try { if (enc.step(24)) { finish(enc.bytes(), "audio/flac", "flac", "FLAC"); return; } } catch (e) { broke(); return; }
            pct(enc.progress());
            soon(step);
          };
          soon(step);
        }, broke);
      } else finish(C.wavBytes(chans, rate, bits), "audio/wav", "wav", "WAV");
    };
  }
  // Export of a mix over an hour: rendered in parts, each part encoded as it
  // comes (MP3 through the streaming encoder, WAV as its samples after one
  // header), so the whole mix is never in memory at once. Opus stays for
  // mixes up to an hour (the browser's encoder wants the whole buffer).
  // SX1: m3 = { kbps, opts (the MP3's tags), mono } from doExport
  function exportLong(dest, r, fmt, rate, title, give, bits, m3) {
    give = give || function () {};
    m3 = m3 || { kbps: prefs.kbps, opts: { title: title }, mono: false };
    bits = bits === 16 || bits === 24 ? bits : prefs.bits;
    if (fmt === "opus") { showToast(t("export.opusLong")); give(null); return; }
    if (fmt === "flac") { showToast(t("export.flacLong")); give(null); return; }
    var total = C.partPlan(r, rate).reduce(function (n, p) { return n + p.len; }, 0), enc = null, wav = [], parts = 0;
    var status = function (s) { $("export-status").textContent = s; };
    exportBusy(true);
    status(t("export.busy"));
    if (fmt === "mp3") enc = new E.Mp3Encoder(null, rate, m3.kbps, Object.assign({}, m3.opts, { channels: m3.mono ? 1 : 2, samples: total }));
    else wav.push(C.wavHeader(total, 2, rate, bits));
    mixParts(r, rate, function (chans, off, i, n) {
      parts = n;
      if (enc) { enc.push(m3.mono ? [monoOf(chans)] : chans); return drainMp3(enc, function (x) { status(t("export.encoding", { n: Math.floor(x * 100) })); }); }
      wav.push(C.wavBytes(chans, rate, bits).subarray(44));
    }, function (i, n) { status(t("export.part", { i: i, n: n })); }).then(function () {
      return enc ? drainMp3(enc).then(function () { return new Blob([enc.bytes()], { type: "audio/mpeg" }); }) : new Blob(wav, { type: "audio/wav" });
    }).then(function (blob) {
      exportBusy(false);
      status("");
      hideDlg("export-dlg");
      var ext = enc ? "mp3" : "wav", mime = blob.type;
      if (dest === "capture") give({ name: C.fileName(title, ext), blob: blob });
      else if (dest === "send") sendMix(blob, C.fileName(title, ext));
      else if (dest === "music" || dest === "lyrics") addToMusic(blob, C.fileName(title, ext), dest === "lyrics" ? title : null);
      else saveBlob(blob, C.fileName(title, ext), mime, enc ? "MP3" : "WAV", "." + ext);
    }, function (e) { exportWhy = whyOf(e); exportBusy(false); status(""); showToast(t(e && e.message === "noaudio" ? "toast.noAudio" : "toast.exportFail")); give(null); });
  }

  // ---------- 9a. To other apps: Music, Ringtone Composer ----------
  var MUSIC_DIR = "/internal/Music";
  function shellHas() {
    try { var w = window.parent; return !!w && w !== window && typeof w.__orosOpenAt === "function"; } catch (e) { return false; }
  }
  function shellOpen(app, target) {
    try { if (shellHas()) { window.parent.__orosOpenAt(app, target); return true; } } catch (e) {}
    return false;
  }
  function musicFs() { var f = fsApi(); return f && typeof f.mkdir === "function" && typeof f.stat === "function" ? f : null; }
  // "name.mp3", or "name (2).mp3", "name (3).mp3"… when taken. → path or null
  function freeMusicPath(fs, name) {
    var dot = name.lastIndexOf("."), base = name.slice(0, dot), ext = name.slice(dot), n = 1;
    var next = function () {
      var p = MUSIC_DIR + "/" + (n === 1 ? name : base + " (" + n + ")" + ext);
      return Promise.resolve(fs.stat(p)).then(function () { return true; }, function () { return false; }).then(function (taken) {
        if (!taken) return p;
        n++;
        return n > 500 ? null : next();
      });
    };
    return next();
  }
  // lyricsFor: a title → the mix opens in Lyric Sync (wave 3 of Lyric
  // Sync) instead of Music, to time its lyrics.
  function addToMusic(blob, name, lyricsFor) {
    var fs = musicFs();
    if (!fs) { showToast(t("toast.toMusicFail")); return; }
    Promise.resolve(fs.mkdir(MUSIC_DIR)).then(function () { return freeMusicPath(fs, name); }).then(function (p) {
      if (!p) throw new Error("full");
      return Promise.resolve(fs.writeBlob(p, blob)).then(function () { return p; });
    }).then(function (p) {
      showToast(t("toast.toMusic"));
      if (lyricsFor != null) shellOpen("lyricsync", { musicPath: p, title: String(lyricsFor).slice(0, 200) });
      else shellOpen("music", { playPath: p });
    }, function () { showToast(t("toast.toMusicFail")); });
  }
  // "Send to an app…" (BR-SEND-12): the mix goes to /internal/Music like
  // Add to Music, then the shell's "Send to…" sheet offers it (Transfer,
  // Mail, Music…). The share item lets "Send to someone…" send it too.
  function sendApi() {
    try { var w = window.parent; return w && w !== window && w.orosSend && typeof w.orosSend.open === "function" ? w.orosSend : null; } catch (e) { return null; }
  }
  function sendMix(blob, name) {
    var fs = musicFs(), api = sendApi();
    if (!fs || !api) { showToast(t("toast.toMusicFail")); return; }
    Promise.resolve(fs.mkdir(MUSIC_DIR)).then(function () { return freeMusicPath(fs, name); }).then(function (p) {
      if (!p) throw new Error("full");
      return Promise.resolve(fs.writeBlob(p, blob)).then(function () { return p; });
    }).then(function (p) {
      showToast(t("toast.toMusic"));
      api.open({ kind: "files", data: { items: [{ path: p, name: p.split("/").pop() }] } });
    }, function () { showToast(t("toast.toMusicFail")); });
  }
  // The audible instrument notes of the export range (no drum kit) as
  // one RTTTL melody, handed to Ringtone Composer's Import dialog.
  function makeRingtone() {
    if (!proj) return;
    var r = C.exportRange(proj, projClips()), trs = tracks(), aud = C.audibleIn(trs, C.routing(trs)), keep = {};
    trs.forEach(function (tr) { if (instOf(tr) !== "drums" && aud[tr.id]) keep[tr.id] = true; });
    var notes = passNotes(r.a, r.b).filter(function (q) { return keep[q.t]; });
    var text = C.toRtttl(notes, proj.bpm, proj.name || t("proj.untitled"));
    if (!text) { showToast(t("toast.ringNoNotes")); return; }
    hideDlg("export-dlg");
    shellOpen("ringtones", { importText: { text: text } });
  }
  function saveBlob(blob, name, mime, desc, ext) {
    saveFileP(blob, name, mime, desc, ext).then(function (ok) { if (ok) showToast(t("toast.file")); });   // cancel = silent exit
  }
  // → Promise<true when saved>. The shell's dialog takes any Blob, a
  // multi-GB one too (written a piece at a time).
  function saveFileP(blob, name, mime, desc, ext) {
    var dlg = dialogHost();
    if (dlg && typeof dlg.saveFile === "function") {
      var acc = {}; acc[mime] = [ext];
      return Promise.resolve(dlg.saveFile({ blob: blob, filename: name, mime: mime, types: [{ description: desc, accept: acc }] }))
        .then(function (res) { return !!(res && res.ok); }, function () { return false; });
    }
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 40000);
    return Promise.resolve(true);
  }

  // ---------- 9b. orOS file (.orosstudio) ----------
  // One project = one orOS bundle (../bundle.js, package.js):
  // content.json is the project in core.js's model (tracks, clips,
  // MIDI notes, effect chains with their settings, automation, tempo,
  // loop), media/<sha256>.<ext> the audio its clips play and the
  // effects' files (Convolution's IR), taken from the disk as Blobs and
  // never read whole into memory (writeBlob; read(file, { big: true })
  // to open), preview/tracks.txt + song.mid (the instrument tracks) +
  // thumbnail.png (the timeline). Opening one always makes a NEW
  // project with fresh ids; the audio is copied to the disk.
  var OROS_MIME = "application/x-oros-studio", OROS_EXT = ".orosstudio";
  function bundleApi() { return window.OrosBundle && window.StudioPackage ? window.OrosBundle : null; }
  function pctOf(d, tot) { return tot > 0 ? Math.min(100, Math.floor(d * 100 / tot)) : 0; }
  function pathExt(p) { var m = /\.([a-z0-9]{1,5})$/i.exec(p || ""); return m ? m[1].toLowerCase() : "wav"; }
  // disk files the effect chains of a project use
  function fxFilesOf(pid) {
    var p = C.find(data, "projects", pid), out = [];
    [p ? p.fx : []].concat(C.tracksOf(data, pid).map(function (tr) { return tr.fx; }))
      .concat(C.ofProject(data, "clips", pid).map(function (c) { return c.fx; })).forEach(function (items) {   // + take FX (D0)
      (items || []).forEach(function (x) {
        Object.keys(x.f || {}).forEach(function (k) { if (out.indexOf(x.f[k]) < 0) out.push(x.f[k]); });
      });
    });
    return out;
  }
  // preview/song.mid: every instrument track, in project time (type 1)
  function songMidi(pid) {
    var parts = [];
    C.tracksOf(data, pid).forEach(function (tr) {
      var notes = [];
      clipsOf(tr.id).forEach(function (c) { if (c.mu !== 1) C.clipNotes(c, 0, C.MAX_SEC).forEach(function (q) { notes.push([q.p, q.at, q.end - q.at, q.v]); }); });
      if (notes.length && parts.length < 15) parts.push(midiPart(tr, notes));
    });
    if (!parts.length) return null;
    try { return N.writeSmf({ bpm: proj.bpm, sig: proj.sig, name: proj.name || t("proj.untitled"), tracks: parts }, 1); } catch (e) { return null; }
  }
  // preview/thumbnail.png: the timeline, one row per track
  function songThumb(pid) {
    var trs = C.tracksOf(data, pid), end = Math.max(1, C.projectEnd(C.ofProject(data, "clips", pid)));
    var W = 512, RH = 40, H = Math.max(64, 12 + trs.length * RH);
    var cv = document.createElement("canvas"), g = cv.getContext && cv.getContext("2d");
    if (!g || !cv.toBlob) return Promise.resolve(null);
    cv.width = W; cv.height = H;
    g.fillStyle = "#1c1d22"; g.fillRect(0, 0, W, H);
    var k = (W - 12) / end;
    trs.forEach(function (tr, i) {
      var y = 6 + i * RH;
      g.fillStyle = "rgba(255,255,255,0.04)"; g.fillRect(0, y, W, RH - 4);
      clipsOf(tr.id).forEach(function (c) {
        var x = 6 + c.at * k, w = Math.max(2, c.len * k), h = RH - 8;
        g.globalAlpha = 0.85; g.fillStyle = tr.color; g.fillRect(x, y + 2, w, h);
        g.globalAlpha = 1; g.fillStyle = "rgba(0,0,0,0.45)";
        if (C.isMidi(c)) {
          C.clipNotes(c, c.at, C.clipEnd(c)).forEach(function (q) {
            g.fillRect(6 + q.at * k, y + 2 + h - (q.p / 127) * h, Math.max(2, (q.end - q.at) * k - 1), 3);
          });
        } else {
          var pk = peakCache[c.s];
          if (pk) {
            for (var px = 0; px < w; px += 2) {
              var b = Math.floor((c.off + px / k) * PEAKS_PER_S) * 2;
              var v = Math.min(1, Math.max(Math.abs(pk[b] || 0), Math.abs(pk[b + 1] || 0)));
              g.fillRect(x + px, y + 2 + h / 2 - v * h / 2, 1.5, Math.max(1, v * h));
            }
          }
        }
      });
    });
    return new Promise(function (res) {
      cv.toBlob(function (b) {
        if (!b) { res(null); return; }
        b.arrayBuffer().then(function (ab) { res(new Uint8Array(ab)); }, function () { res(null); });
      }, "image/png");
    });
  }
  function fileTitle(s) {
    return String(s || "").replace(/[\u0000-\u001f\u007f\/\\:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Studio";
  }
  function saveOros() {
    var B = bundleApi(), SP = window.StudioPackage;
    if (!B || !proj || recording) return;
    flush();
    hideDlg("proj-dlg");
    var pid = proj.id, p0 = proj, fs = fsApi();
    var used = {};
    allClips().forEach(function (c) { if (c.s) used[c.s] = true; });
    var items = C.ofProject(data, "sources", pid).filter(function (s) { return used[s.id]; })
      .map(function (s) { return { src: s.id, path: s.path }; })
      .concat(fxFilesOf(pid).map(function (path) { return { fx: path, path: path }; }));
    var keys = { src: {}, fx: {} }, media = {}, missing = 0, total = 0, done = 0;
    busy(t("oros.reading", { n: 0 }));
    var chain = Promise.resolve();
    items.forEach(function (it) {
      chain = chain.then(function () {
        if (!fs) return null;
        return Promise.resolve(fs.readBlob(it.path)).then(function (b) { return b || null; }, function () { return null; });
      }).then(function (b) { it.blob = b; if (b) total += b.size; });
    });
    items.forEach(function (it) {
      chain = chain.then(function () {
        if (!it.blob) { missing++; return; }
        return B.digest(it.blob, function (n) { done += n; busy(t("oros.reading", { n: pctOf(done, total) })); }).then(function (d) {
          var key = d.sha + "." + pathExt(it.path);
          media[key] = it.blob;
          if (it.src) keys.src[it.src] = key; else keys.fx[it.fx] = key;
        });
      });
    });
    var built = null;
    chain.then(function () {
      built = SP.build(data, pid, keys, {
        fxName: function (id) { return FX.nameOf(id); },
        instName: function (id) { return window.StudioMidi.PRESETS[id] ? t("snd." + id) : id; },
        words: { untitled: t("proj.untitled"), tempo: t("oros.w.tempo"), length: t("oros.w.length"), master: t("f.master"), fx: t("fx.open"),
                 audio: t("oros.w.audio"), inst: t("oros.w.inst"), clips: t("oros.w.clips"), notes: t("oros.w.notes"),
                 mute: t("oros.w.muted"), solo: t("oros.w.solo"), midi: t("mi.clip"), markers: t("oros.w.markers") }
      });
      return songThumb(pid).catch(function () { return null; });
    }).then(function (thumb) {
      var preview = [{ name: "tracks.txt", data: built.tracksTxt, type: "text/plain" }];
      var mid = songMidi(pid);
      if (mid) preview.push({ name: "song.mid", data: mid, type: "audio/midi" });
      busy(t("oros.packing", { n: 0 }));
      return B.writeBlob({
        mime: OROS_MIME, app: "studio", schema: "studio/1",
        content: built.content,
        meta: { title: p0.name || "", modified: new Date(p0.m || Date.now()).toISOString(), id: pid, language: LANG, generator: "orOS Studio" },
        generator: "orOS Studio",
        media: media, thumbnail: thumb, preview: preview, date: new Date(),
        onProgress: function (d, tot) { busy(t("oros.packing", { n: pctOf(d, tot) })); }
      });
    }).then(function (blob) {
      busy(null);
      if (missing) showToast(t("oros.missing", { n: missing }));
      return saveFileP(blob, fileTitle(p0.name || t("proj.untitled")) + OROS_EXT, OROS_MIME, "orOS Studio", OROS_EXT);
    }).then(function (ok) {
      if (ok && !missing) showToast(t("toast.file"));
    }, function (e) {
      busy(null);
      try { console.error("[orOS] studio: .orosstudio", e); } catch (x) {}
      showToast(t("oros.fail"));
    });
  }

  // Picked or dropped files: .orosstudio bundles (by their first bytes;
  // a ZIP named .orosstudio too, so a broken one gets a message) open as
  // new projects, after the audio and MIDI files are imported.
  function isOros(f) {
    var B = bundleApi();
    if (!B || isMidiFile(f) || typeof f.slice !== "function") return Promise.resolve(false);
    return f.slice(0, 128).arrayBuffer().then(function (ab) {
      var k = B.sniff(new Uint8Array(ab));
      return k === OROS_MIME || (k !== null && /\.orosstudio$/i.test(f.name || ""));
    }, function () { return false; });
  }
  function routeFiles(files) {
    var rpp = files.filter(isRpp);
    files = files.filter(function (f) { return !isRpp(f); });
    if (rpp.length) rpp.reduce(function (p, f) { return p.then(function () { return importRppFile(f); }); }, Promise.resolve());
    return Promise.all(files.map(isOros)).then(function (flags) {
      var ours = files.filter(function (f, i) { return flags[i]; });
      var rest = files.filter(function (f, i) { return !flags[i]; });
      return Promise.resolve(rest.length ? importFiles(rest) : null).then(function () {
        return ours.reduce(function (p, f) { return p.then(function () { return openOros(f); }); }, Promise.resolve());
      });
    });
  }
  function orosFail(name) {
    return function (e) {
      busy(null);
      showToast(e && e.code === "newer" ? t("oros.newer") : t("oros.bad", { name: name }));
    };
  }
  function openOros(f) {
    var B = bundleApi(), name = f.name || OROS_EXT;
    if (!B) return Promise.resolve();
    busy(t("oros.opening", { name: name, n: 0 }));
    return B.read(f, { mime: OROS_MIME, big: true, onProgress: function (d, tot) { busy(t("oros.opening", { name: name, n: pctOf(d, tot) })); } })
      .then(function (r) { return addOros(r, name); }, orosFail(name));
  }
  function openOrosFolder() {
    var B = bundleApi();
    if (!B) return;
    hideDlg("proj-dlg");
    B.pickFolder().then(function (files) {
      if (!files || !files.length) return;
      var first = files[0], name = String(first.webkitRelativePath || first.name || "").split("/")[0] || OROS_EXT;
      busy(t("oros.opening", { name: name, n: 0 }));
      return B.readFolder(files, { mime: OROS_MIME, big: true, onProgress: function (d, tot) { busy(t("oros.opening", { name: name, n: pctOf(d, tot) })); } })
        .then(function (r) { return addOros(r, name); }, orosFail(name));
    });
  }
  function pickOros() {
    hideDlg("proj-dlg");
    pickFilesP(OROS_EXT + "," + OROS_MIME).then(function (files) { if (files && files.length) routeFiles(files); });
  }
  // A read bundle → a NEW project: its audio onto the disk first, then
  // the project, tracks, sources and clips into the data. Resolves
  // { pid, name, files (the paths written) } or { err } (the Assistant's
  // create, Gate studio_import, reads it). title: a name for the new
  // project instead of the file's.
  function addOros(r, name, title) {
    var SP = window.StudioPackage, parsed;
    try {
      parsed = SP.parse(r.content, { newId: function (k) { return C.newId(k, Math.random); }, now: Date.now(), title: r.meta && r.meta.title,
                                     hasBook: function (id) { return !!findBook(id); } });
    } catch (e) { orosFail(name)(e); return Promise.resolve({ err: e && e.code === "newer" ? "newer" : "notbundle" }); }
    var fs = fsApi(), files = parsed.files.filter(function (x) { return r.media[x.key]; }), written = [];
    if (files.length && !fs) { busy(null); showToast(t("toast.noDisk")); return Promise.resolve({ err: "nodisk" }); }
    if (title) parsed.project.name = String(title).slice(0, C.MAX_NAME);
    if (!parsed.project.name) parsed.project.name = t("proj.default", { n: data.projects.length + 1 });
    var part = C.emptyData();
    part.projects = [parsed.project]; part.tracks = parsed.tracks; part.sources = parsed.sources; part.clips = parsed.clips;
    // D0: the Studio data stays under C.MAX_BYTES (3 MB, it shares the device's storage with the other apps)
    if (!C.fitsStore(C.mergeStudio(data, part))) { busy(null); showToast(t("toast.dataBig")); return Promise.resolve({ err: "big" }); }
    return files.reduce(function (p, x, i) {
      return p.then(function () {
        busy(t("oros.copying", { n: i + 1, m: files.length }));
        var m = r.media[x.key];
        var blob = m.blob || new Blob([m.bytes], { type: m.type });
        return Promise.resolve(fs.writeBlob(x.path, blob)).then(function () { written.push(x.path); });
      });
    }, Promise.resolve()).then(function () {
      data = C.mergeStudio(data, part);
      save();
      busy(null);
      openProject(C.find(data, "projects", parsed.project.id));
      if ($("proj-dlg").open) renderProjects();
      showToast(t("oros.opened", { name: parsed.project.name }));
      return { pid: parsed.project.id, name: parsed.project.name, files: written.slice(), ids: parsed.ids };
    }, function () {
      busy(null);
      written.forEach(function (p) { try { Promise.resolve(fs.rm(p)).catch(function () {}); } catch (e) {} });
      showToast(t("toast.writeFail"));
      return { err: "write" };
    });
  }
  // The Assistant's create (Gate studio_import): an .orosstudio from the
  // disk (Claude's folders) as a NEW project, as Import does.
  function importPath(path, title) {
    var B = bundleApi(), fs = fsApi(), name = String(path || "").replace(/^.*\//, "") || OROS_EXT;
    if (/\.rpp$/i.test(name)) return importRppPath(path, title);
    if (!B) return Promise.resolve({ err: "error" });
    if (!fs) return Promise.resolve({ err: "nodisk" });
    busy(t("oros.opening", { name: name, n: 0 }));
    var cloudErr = false;
    return Promise.resolve().then(function () { return fs.readBlob(path); }).catch(function () { return null; }).then(function (blob) {
      // G-S1 (STUDIO-DAW): a file of an orOS Drive folder that is in the
      // cloud only on this device is downloaded first (vault cloudBlob)
      var V = vaultApi();
      if (blob || !V || typeof V.cloudBlob !== "function") return blob;
      return Promise.resolve(V.cloudBlob(path)).catch(function () { cloudErr = true; return null; });
    }).then(function (blob) {
      if (!blob) throw { code: cloudErr ? "cloud" : "nofile" };
      return B.read(blob, { mime: OROS_MIME, big: true, onProgress: function (d, tot) { busy(t("oros.opening", { name: name, n: pctOf(d, tot) })); } });
    }).then(function (r) { return addOros(r, name, title); }, function (e) {
      var nofile = e && (e.code === "nofile" || e.code === "cloud");
      if (nofile) { busy(null); showToast(t("oros.bad", { name: name })); } else orosFail(name)(e);
      return { err: nofile ? e.code : e && e.code === "newer" ? "newer" : "notbundle" };
    });
  }

  // ---------- 9c. REAPER projects (.rpp, STUDIO-DAW D1) ----------
  // studio/rpp.js makes the project an .orosstudio package content, which
  // opens as a NEW project through addOros (fresh ids, every field
  // checked, the 3 MB guard). Media stay where they are: the folder of the
  // .rpp on the orOS disk (an orOS Drive folder) is the base of its
  // relative FILE paths (Chris 2026-12-05: media stay where they are in Drive).
  function isRpp(f) { return !!f && /\.rpp$/i.test(f.name || ""); }
  function rppApi() {
    if (window.StudioRpp) return Promise.resolve(window.StudioRpp);
    return new Promise(function (res, rej) {
      var sc = document.createElement("script");
      sc.src = "rpp.js";
      sc.onload = function () { if (window.StudioRpp) res(window.StudioRpp); else rej(new Error("rpp")); };
      sc.onerror = function () { rej(new Error("rpp")); };
      document.head.appendChild(sc);
    });
  }
  // the NULL JSFX effects the project names, loaded so their sliders are known
  function rppEffects(text) {
    var ids = {}, re = /tech\.nulljsfx\.([a-z0-9_-]+)|NULL[^"\n]*?\/([a-z0-9_]+?)(?:_gfx)?\.jsfx/gi, m;
    while ((m = re.exec(text))) ids[(m[1] || m[2]).toLowerCase().replace(/-/g, "_")] = 1;
    return Promise.resolve(FX.loadCatalog()).catch(function () { return null; }).then(function () {
      return Promise.all(Object.keys(ids).filter(rppKnown).map(function (id) {
        return Promise.resolve(FX.meta(id)).catch(function () { return null; });
      }).concat([rppParamsLoad(), rppStateLoad()]));
    });
  }
  // P2 part 2 (orOS-20261208-parity-1, null-jsfx 4.4): NULL JSFX's state
  // conversion (nullfx/runtime/null-state.js, NULLState) carries what an
  // effect learnt between Studio and a CLAP in REAPER; without it (offline,
  // an older bundle) Save to REAPER reports rt.learnt as before
  var rppStateP = null;
  function rppStateLoad() {
    if (window.NULLState) return Promise.resolve(window.NULLState);
    if (rppStateP) return rppStateP;
    rppStateP = new Promise(function (res) {
      var sc = document.createElement("script");
      sc.src = "nullfx/runtime/null-state.js?v=" + VER;
      sc.onload = function () { res(window.NULLState || null); };
      sc.onerror = function () { rppStateP = null; res(null); };
      document.head.appendChild(sc);
    });
    return rppStateP;
  }
  // FX-MAP (inbox nulljsfx-20261206-1): NULL JSFX's parameter map
  // (nullfx/fx/params.json, null-jsfx web/STATE_FORMATS.md): a CLAP or
  // VST3 state's DPF symbols → Studio's slider numbers, read lazily with
  // the first .rpp; without it (offline) rpp.js falls back to the order
  var rppParams = null, rppParamsP = null;
  function rppParamsLoad() {
    if (rppParams || rppParamsP) return rppParamsP || Promise.resolve(rppParams);
    rppParamsP = fetch("nullfx/fx/params.json?v=" + VER).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      rppParams = j && j.format === 1 && j.plugins && typeof j.plugins === "object" ? j : null;
      rppParamsP = null;
      return rppParams;
    }, function () { rppParamsP = null; return null; });
    return rppParamsP;
  }
  function rppMeta(id) {
    if (!rppKnown(id)) return null;
    var m = FX.fxMeta(id), pm = rppParams && rppParams.plugins[id];
    if (!m || !pm || !Array.isArray(pm.sliders)) return m;
    // P1: the CLAP id and REAPER name, the JSFX paths: Save to REAPER writes new effects with them
    return Object.assign({}, m, { params: pm.sliders, clap: pm.clap, jsfx: pm.jsfx, name: m.name || pm.name });
  }
  function rppKnown(id) { return (FX.catalog() || []).concat(FX.instruments() || []).some(function (e) { return e.id === id; }); }
  function rppReportText(report) {
    return report.map(function (r) { return t("rpp.r." + r.k) + (r.n > 1 ? " (" + r.n + ")" : "") + (r.x ? ": " + r.x : ""); }).join("\n");
  }
  // text of a .rpp → { pid, name, files, report, counts } or { err }
  // RT1: path (the .rpp on the orOS disk) links the new song to the file:
  // Save to REAPER writes the song's changes into it.
  function importRpp(text, name, base, title, path) {
    busy(t("oros.opening", { name: name, n: 0 }));
    var R;
    var side = {};
    return rppApi().then(function (api) { R = api; return rppEffects(text); }).then(function () {
      return base ? rppPrintSide(R, base, text).then(function (x) { side = x; }) : null;   // P5
    }).then(function () {
      var out;
      try {
        out = R.toPackage(text, { base: base, name: title || name.replace(/\.rpp$/i, ""),
                                  fxMeta: rppMeta, nullState: window.NULLState || null, printSide: side });
      } catch (e) { busy(null); showToast(t("rpp.bad", { name: name })); return { err: "notrpp" }; }
      return addOros({ content: out.content, media: {}, meta: {} }, name, title).then(function (r) {
        if (r.err) return r;
        r.report = out.report.map(function (x) { return { k: x.k, n: x.n, x: x.x, what: R.REPORT_EN[x.k] || x.k }; });
        r.counts = out.counts;
        rppShowLanes(r.pid, out.shown);
        var linked = path ? rppLinkNew(r, text, path, R, { base: base, name: title || name.replace(/\.rpp$/i, ""), fxMeta: rppMeta, nullState: window.NULLState || null, printSide: side }) : false;
        r.linked = linked;
        if (base) rppTuningsIn(base, r.pid).catch(function () {});     // TUN-SONG
        if (base) rppKeysIn(base, r.pid).catch(function () {});        // P4
        showToast((linked ? t("rt.linked") + " " : "") + t("rpp.opened", { name: r.name, t: out.counts.tracks, c: out.counts.clips }) + (out.report.length ? " " + t("rpp.diff", { list: out.report.slice(0, 4).map(function (x) { return t("rpp.r." + x.k) + (x.n > 1 ? " (" + x.n + ")" : ""); }).join("; ") + (out.report.length > 4 ? "; …" : "") }) : ""));
        if (out.report.length) try { console.info("[orOS] studio: REAPER import\n" + rppReportText(out.report)); } catch (e) {}
        return r;
      });
    }, function () { busy(null); showToast(t("rpp.bad", { name: name })); return { err: "error" }; });
  }
  // Lanes REAPER showed (PARMENV VIS 1) open under their tracks: the
  // package keeps the tracks' order and the slots' order, so the place
  // finds the new ids (STUDIO-DAW chat-20261206-3).
  function rppShowLanes(pid, shown) {
    if (!pid || !shown || !shown.length) return;
    var list = data.tracks.filter(function (x) { return x.p === pid; }).sort(function (a, b) { return a.ord - b.ord; });
    shown.forEach(function (s) {
      var tr = list[s.t], slot = tr && tr.fx && tr.fx[s.s];
      if (!slot) return;
      var k = C.fxLaneKey(slot.u, s.i);
      if (!(tr.auto || []).some(function (l) { return l.k === k; })) return;
      prefs.auto[tr.id] = true; prefs.autoSel[tr.id] = k;
    });
    savePrefs(); renderRows();
  }
  function importRppPath(path, title) {
    var fs = fsApi(), name = String(path || "").replace(/^.*\//, "");
    if (!fs) return Promise.resolve({ err: "nodisk" });
    var cloudErr = false;
    return Promise.resolve().then(function () { return fs.readBlob(path); }).catch(function () { return null; }).then(function (blob) {
      var V = vaultApi();
      if (blob || !V || typeof V.cloudBlob !== "function") return blob;
      return Promise.resolve(V.cloudBlob(path)).catch(function () { cloudErr = true; return null; });
    }).then(function (blob) {
      if (!blob) { showToast(t("oros.bad", { name: name })); return { err: cloudErr ? "cloud" : "nofile" }; }
      if (blob.size > RPP_MAX) { showToast(t("rpp.bad", { name: name })); return { err: "notrpp" }; }
      return blob.text().then(function (txt) {
        // RT1: the song already linked to this file opens when the file is as Studio left it
        var R0 = window.StudioRpp, was = rppLinkedTo(path);
        if (was && R0 && was.rpp.h === R0.hash(txt) && !title) { openProject(was); showToast(t("rt.reopened", { name: was.name })); return { pid: was.id, name: was.name, files: [], linked: true }; }
        return importRpp(txt, name, path.replace(/\/[^\/]*$/, ""), title, path).then(function (r) {
          if (was && r && r.linked) showToast(t("rt.relinked", { name: was.name }));
          return r;
        });
      });
    });
  }
  // a .rpp picked from the computer: its media are found only when it lies in an orOS Drive folder
  function importRppFile(f) {
    if (f.size > RPP_MAX) { showToast(t("rpp.bad", { name: f.name })); return Promise.resolve(); }
    return f.text().then(function (txt) { return importRpp(txt, f.name, "", ""); });
  }
  var RPP_MAX = 64 * 1024 * 1024;

  // ---------- 9d. Save to REAPER (RPP-RT wave RT1, Chris 2026-12-07) ----------
  // The .rpp stays the master: a song opened from a .rpp on the orOS disk
  // is linked to it (project.rpp, core.js normRppLink), and Save to REAPER
  // writes into the file only what changed since (rpp.js patch: every
  // other byte stays). A file changed in REAPER since Studio read it is
  // never overwritten. Studio-only tools are off in a linked song (Chris:
  // «Ναι, κλειστά»), so REAPER plays what Studio plays.
  function rppLink() { return proj && proj.rpp && typeof proj.rpp.path === "string" ? proj.rpp : null; }
  function rppLinkedTo(path) { return data.projects.filter(function (p) { return p.rpp && p.rpp.path === path; })[0] || null; }
  function rppOff() { if (!rppLink()) return false; showToast(t("rt.off")); return true; }
  function rppLinkNew(r, text, path, R, opts) {
    var p = C.find(data, "projects", r.pid);
    if (!p || !r.ids || typeof R.linkOf !== "function") return false;
    var lk = R.linkOf(text, opts, r.ids);
    if (lk.missing) return false;                 // items without REAPER's ids: opened as a copy only
    var link = C.normRppLink(Object.assign({ path: path, h: R.hash(text) }, lk.link));
    if (!link) return false;
    data.projects.filter(function (q) { return q.id !== p.id && q.rpp && q.rpp.path === path; }).forEach(function (q) {
      var y = Object.assign({}, q); delete y.rpp; put("projects", y);   // the older song keeps its data, unlinked
    });
    put("projects", Object.assign({}, p, { rpp: link }));
    save();
    if (proj && proj.id === p.id) { proj = C.find(data, "projects", p.id); rppLockCheck(); }   // RT2
    rppSizeText(p.id, path).then(function (z) { if (z.big) showToast(t("rt.tooBig")); }).catch(function () {});   // RT4
    rppUi();
    return true;
  }
  function rppUi() {
    var b = $("rt-btn"), ro = !!rppLink() && rtLock.ro && !!proj && rtLock.pid === proj.id;
    if (!b) return;
    b.hidden = !rppLink();
    b.textContent = ro ? t("rt.roBtn") : t("rt.btn");
    b.classList.toggle("warn", ro);
    b.title = ro ? t("rt.ro", { who: rtLock.who }) : "";
  }
  var rtBusy = false;
  // TH-4: a MIDI clip's lyrics as [[seconds from the clip's source start, syllable]] (null: cannot place them)
  function rppLyrics(c) {
    var TH = window.StudioTheory;
    if (!TH || !c.ly || !Array.isArray(c.n)) return c.ly ? null : [];
    return TH.smfLyrics(c.n.map(function (q) { return [q[0], q[1], q[2], q[3]]; }), c.ly, 0.03);
  }
  function rppSave() {
    var link = rppLink(), fs = fsApi();
    if (!link || rtBusy) return false;
    if (!fs) { showToast(t("toast.noDisk")); return true; }
    // RT-LOCK2: still asking the cloud who has it open
    if (rtLock.checking && proj && rtLock.pid === proj.id) { showToast(t("rt.checking")); return true; }
    // RT2: REAPER (or another device) has it open: take it over first
    if (rtLock.ro && proj && rtLock.pid === proj.id) {
      rtAsk(t("rt.askTake", { who: rtLock.who }), t("rt.take"), function () {
        rppApi().then(function (R) { return rppLockTake(R, true); }).then(function () { rppSave(); });
      });
      return true;
    }
    flush();
    var pid = proj.id, name = link.path.replace(/^.*\//, ""), R;
    rtBusy = true; busy(t("rt.saving", { name: name }));
    var done = function (msg) { rtBusy = false; busy(null); if (msg) showToast(msg); };
    var p5 = { prints: {}, media: {}, side: {}, n: 0, m: 0 };     // P5: prints, media copied, print .json read
    var patchOf = function (text) {
      var p = C.find(data, "projects", pid);
      var cur = { project: p, tracks: C.ofProject(data, "tracks", pid), clips: C.ofProject(data, "clips", pid), sources: C.ofProject(data, "sources", pid) };
      return R.patch(text, cur, link, { base: link.path.replace(/\/[^\/]*$/, ""), name: p.name, SP: window.StudioPackage,
                                        fxMeta: rppMeta, nullState: window.NULLState || null,
                                        lyrics: rppLyrics, prints: p5.prints, media: p5.media, printSide: p5.side,
                                        guid: function () { return rppGuid(); } });
    };
    var p5Text = function () { return [p5.n ? t("rt.prints", { n: p5.n }) : "", p5.m ? t("rt.copied", { n: p5.m }) : ""].filter(Boolean).join(" "); };
    // RT2 (D4): REAPER changed the file since Studio read it: Studio's
    // version goes beside it, both stay, and Chris picks
    var conflict = function (text) {
      var out;
      try { out = patchOf(text); } catch (e) { done(t("rt.changed", { name: name })); return; }
      return rppConflictCopy(R, link.path, out.text).then(function (cp) {
        done();
        rtAsk(t("rt.conflict", { name: name, copy: cp.replace(/^.*\//, "") }), t("rt.openReaper"), function () {
          if (proj && proj.id === pid) importRppPath(link.path);
        });
      }, function () { done(t("rt.fail", { name: name })); });
    };
    rppApi().then(function (api) {
      R = api;
      // TH-4: lyrics go into the .rpp as lyric events, placed on the notes by StudioTheory
      var sung = C.ofProject(data, "clips", pid).some(function (c) { return !!c.ly; });
      return sung && !window.StudioTheory ? cmdLoad().then(null, function () {}) : null;
    }).then(function () { return rppReadText(link.path); }).then(function (text) {
      if (text === null) { done(t("rt.missing", { name: name })); return; }
      return rppEffects(text).then(function () {
        // P5: what Studio's prints keep (.json beside each), the media that come into the song's folder, the prints
        var base = link.path.replace(/\/[^\/]*$/, "");
        return rppPrintSide(R, base, text).then(function (side) { p5.side = side; return rppMedia(R, base, pid, link); })
          .then(function (m) { p5.media = m.media; p5.m = m.n; return rppPrints(R, base, pid, p5.media); })
          .then(function (pr) { p5.prints = pr.prints; p5.n = pr.n; busy(t("rt.saving", { name: name })); });
      }).then(function () {
        if (R.hash(text) !== link.h) return conflict(text);
        var out;
        try { out = patchOf(text); } catch (e) { done(t("rt.fail", { name: name })); return; }
        var kept = out.report.length ? " " + t("rt.kept", { list: out.report.slice(0, 4).map(function (x) { return t("rt.r." + x.k.slice(3)) + (x.n > 1 ? " (" + x.n + ")" : ""); }).join("; ") + (out.report.length > 4 ? "; …" : "") }) : "";
        if (out.report.length) try { console.info("[orOS] studio: kept only in Studio\n" + out.report.map(function (x) { return x.k + " " + x.n + (x.x ? " " + x.x : ""); }).join("\n")); } catch (e) {}
        if (!out.changed) { return rppSide(link.path, pid).then(function (x) { x = [x, p5Text()].filter(Boolean).join(" "); done((x ? x : t("rt.nothing")) + kept); }); }
        // right before writing: nobody took it over, and the file is still the one read
        return rppOpenElsewhere(R, link.path, true).then(function (o) {
          if (o) {
            clearInterval(rtLock.timer); rtLock.own = false; rtLock.ro = true; rtLock.who = o.who; rppUi();
            rppLockDrop(R, link.path); rppWatch(R, pid);
            done(t("rt.ro", { who: o.who })); return;
          }
          return rppReadText(link.path).then(function (again) {
            if (again !== null && R.hash(again) !== link.h) return conflict(again);
            return Promise.resolve(fs.writeBlob(link.path, new Blob([out.text], { type: "text/plain" }))).then(function () {
              var q = C.find(data, "projects", pid);
              var nl = C.normRppLink(Object.assign({ path: link.path, h: R.hash(out.text) }, out.link));
              if (q && nl) { put("projects", Object.assign({}, q, { rpp: nl })); save(); if (proj && proj.id === pid) proj = C.find(data, "projects", pid); }
              return rppSide(link.path, pid).then(function (x) {
                x = [x, p5Text()].filter(Boolean).join(" ");
                done(t(out.changed === 1 ? "rt.saved1" : "rt.saved", { name: name, n: out.changed }) + (x ? " " + x : "") + kept);
              });
            }, function () { done(t("rt.fail", { name: name })); });
          });
        });
      });
    }).catch(function () { done(t("rt.fail", { name: name })); });
    return true;
  }
  // what goes beside the .rpp (tunings, P4 sample sets) → the message about it, or ""
  function rppSide(rppPath, pid) {
    return rppTunings(rppPath, pid).then(function (n) {
      return rppKeys(rppPath, pid).then(function (k) {
        return [n ? t("rt.tunings", { n: n }) : "", k ? t("rt.keys", { n: k }) : ""].filter(Boolean).join(" ");
      });
    });
  }
  // ---------- P5 Print for REAPER (plan orOS-20261208-parity-1, Chris 2026-12-08) ----------
  // A clip whose sound only Studio's own DSP makes (stretch with the pitch
  // kept, semitones, formants, stretch markers, the pitch envelope,
  // reverse, a looped clip's spectral edits) is printed on Save to REAPER:
  // the very copy Studio plays (the full-quality stretch, stretch.js) as a
  // 32-bit float WAV in "<song folder>/Media/orOS print/<name>-<key>.wav",
  // which rpp.js makes the item's active take; the take it came from stays
  // in the item, as it was. A print already there (same key) is not made
  // again. The Studio-only fields go beside it as "<same>.json", so the
  // clip opens again with them (rpp.js toPackage o.printSide).
  function printNeeded(c) { return !C.isMidi(c) && !c.ln && (stretchNeeded(c) || c.rv === 1 || (c.lp === 1 && !!(c.sp && c.sp.length))); }
  function printBuf(c) {
    if (stretchNeeded(c)) { var x = stretched[stretchKey(c)]; return (x && x.buf) || null; }   // the full one only
    var b = buffers[c.s];
    if (!b) return null;
    if (c.sp && c.sp.length) { var y = spBufs[spKey(c)]; if (!(y && y.buf && y.from === b)) return null; b = y.buf; }
    return c.rv === 1 ? reversed(audio(), c.s, b) : b;
  }
  function rppPrints(R, base, pid, media) {
    var fs = fsApi(), out = {}, n = 0;
    if (!fs || typeof R.printKey !== "function" || !proj || proj.id !== pid) return Promise.resolve({ prints: out, n: 0 });
    var list = C.ofProject(data, "clips", pid).filter(printNeeded).map(function (c) {
      var s = C.find(data, "sources", c.s), file = s ? (media[s.id] || s.drive || s.path || s.name || "") : "";
      var key = R.printKey(c, file), rel = R.printName(c.name || (s && s.name) || "", key);
      return { c: c, key: key, rel: rel, path: base + "/" + rel };
    });
    if (!list.length) return Promise.resolve({ prints: out, n: 0 });
    return Promise.all(list.map(function (x) {
      return Promise.resolve().then(function () { return fs.readBlob(x.path); }).then(function (b) { x.have = !!(b && b.size > 44); }, function () { x.have = false; });
    })).then(function () {
      var need = list.filter(function (x) { return !x.have && buffers[x.c.s]; });
      // a print still to be made whose file is not loaded: the item keeps the print it has
      list.forEach(function (x) { out[x.c.id] = x.have ? { rel: x.rel, key: x.key } : { keep: 1 }; });
      if (!need.length) return;
      busy(t("rt.printing", { n: need.length }));
      return ensureStretch(true).then(function () {
        return need.reduce(function (pr, x) {
          return pr.then(function () {
            var b = printBuf(x.c);
            if (!b) return;
            var chans = [];
            for (var ch = 0; ch < b.numberOfChannels; ch++) chans.push(b.getChannelData(ch));
            var wav = new Blob([C.wavBytes(chans, b.sampleRate, 32)], { type: "audio/wav" });
            return Promise.resolve(fs.writeBlob(x.path, wav)).then(function () {
              return fs.writeBlob(x.path.replace(/\.wav$/i, ".json"), new Blob([R.printSideText(x.c, x.key)], { type: "application/json" }));
            }).then(function () { out[x.c.id] = { rel: x.rel, key: x.key }; n++; });
          }).catch(function () {});
        }, Promise.resolve());
      });
    }).then(function () { return { prints: out, n: n }; }, function () { return { prints: out, n: n }; });
  }
  // the .json of every print the .rpp names → { rel: its object }
  function rppPrintSide(R, base, text) {
    var fs = fsApi(), out = {};
    if (!fs || !base || typeof R.printFiles !== "function") return Promise.resolve(out);
    return Promise.all(R.printFiles(text).slice(0, 512).map(function (rel) {
      return Promise.resolve().then(function () { return fs.readBlob(base + "/" + rel.replace(/\.wav$/i, ".json")); }).then(function (b) {
        if (!b || b.size > 4 * 1024 * 1024) return;
        return b.text().then(function (tx) { var o = JSON.parse(tx); if (o && typeof o === "object") out[rel] = o; });
      }).catch(function () {});
    })).then(function () { return out; });
  }
  // P5: a clip Studio added whose file is not in the song's folder (a
  // stem, a recording, a file from Files) is copied into "<song
  // folder>/Media/<name>" (a different file of that name: "<name>-<id>"),
  // so REAPER finds it beside the .rpp → { media: { source id: rel }, n }
  function rppMedia(R, base, pid, link) {
    var fs = fsApi(), media = {}, n = 0, known = {};
    Object.keys((link && link.c) || {}).forEach(function (g) { known[link.c[g]] = 1; });
    if (!fs || !base) return Promise.resolve({ media: media, n: 0 });
    var srcs = {};
    C.ofProject(data, "clips", pid).forEach(function (c) {
      if (known[c.id] || C.isMidi(c) || c.ln || !c.s) return;
      var s = C.find(data, "sources", c.s), path = s ? (s.drive || s.path || "") : "";
      if (s && path && path.indexOf(base + "/") !== 0 && /\.(wav|flac|mp3|ogg|opus|aiff?|m4a)$/i.test(path)) srcs[s.id] = { s: s, path: path };
    });
    return Object.keys(srcs).reduce(function (pr, id) {
      return pr.then(function () {
        var x = srcs[id], nm = x.path.replace(/^.*\//, ""), rel = "Media/" + nm;
        return Promise.resolve(fs.readBlob(x.path)).then(function (blob) {
          if (!blob) return;
          var put = function (r) {
            return Promise.resolve().then(function () { return fs.readBlob(base + "/" + r); }).catch(function () { return null; }).then(function (have) {
              if (have && have.size === blob.size) { media[id] = r; return; }
              if (have) return r === rel ? put("Media/" + nm.replace(/(\.[a-z0-9]+)?$/i, "-" + id + "$1")) : null;
              return Promise.resolve(fs.writeBlob(base + "/" + r, blob)).then(function () { media[id] = r; n++; });
            });
          };
          return put(rel);
        });
      }).catch(function () {});
    }, Promise.resolve()).then(function () { return { media: media, n: n }; });
  }
  // TUN-SONG: the song's Scala tunings (project.tu) beside its .rpp, in
  // "null_jsfx_tuning/user-0N.txt", the names REAPER's NULL instruments
  // read from Data/null_jsfx_tuning (orOS-Studio.lua › «Use this song's
  // tunings» copies them there). A slot the song no longer has is removed
  // from that folder; a file already the same is not written.
  // → the number of files written or removed
  function rppTunings(rppPath, pid) {
    var fs = fsApi(), p = C.find(data, "projects", pid), dir = String(rppPath).replace(/\/[^\/]*$/, "") + "/null_jsfx_tuning";
    if (!fs || !p) return Promise.resolve(0);
    var tu = p.tu || {}, n = 0, jobs = [];
    for (var k = 1; k <= C.TUN_SLOTS; k++) (function (k) {
      var path = dir + "/" + C.tuningPath(k).replace(/^.*\//, ""), want = typeof tu[String(k)] === "string" ? tu[String(k)] : null;
      jobs.push(rppReadText(path).then(function (have) {
        if (want !== null && have !== want) return Promise.resolve(fs.writeBlob(path, new Blob([want], { type: "text/plain" }))).then(function () { n++; });
        if (want === null && have !== null && typeof fs.rm === "function") return Promise.resolve(fs.rm(path)).then(function () { n++; });
      }).catch(function () {}));
    })(k);
    return Promise.all(jobs).then(function () { return n; });
  }
  // P4: the NULL Sample Keys sets the song's tracks play, beside its .rpp in
  // "null_jsfx_keys/studio/<id>.txt" + "audio/<id>.wav" (orOS-Studio.lua ›
  // «Use this song's sample sets» copies them into REAPER's
  // Data/null_jsfx_keys/studio, where the CLAP's setfile "studio/<id>.txt"
  // finds them). A file already there with the same size is not written.
  // → the number of sets written
  function rppKeysIds(pid) {
    var ids = {};
    C.ofProject(data, "tracks", pid).forEach(function (tr) {
      (tr.fx || []).forEach(function (x) {
        var m = x.id === "sample_keys" && x.f ? /^\/internal\/Studio\/keys\/([a-z0-9][a-z0-9-]{0,39})\.txt$/.exec(x.f["13"] || "") : null;
        if (m) ids[m[1]] = 1;
      });
    });
    return Object.keys(ids);
  }
  function rppKeys(rppPath, pid) {
    var fs = fsApi(), dir = String(rppPath).replace(/\/[^\/]*$/, "") + "/null_jsfx_keys/";
    if (!fs) return Promise.resolve(0);
    var n = 0;
    return rppKeysIds(pid).reduce(function (pr, id) {
      return pr.then(function () {
        var pairs = [[C.keysAudioFor(C.keysMapPath(id), C.keysAudioRel(id)), dir + C.keysAudioRel(id)], [C.keysMapPath(id), dir + "studio/" + id + ".txt"]], wrote = false;
        return pairs.reduce(function (p2, pr2) {
          return p2.then(function () {
            return Promise.all([Promise.resolve().then(function () { return fs.readBlob(pr2[0]); }), Promise.resolve().then(function () { return fs.readBlob(pr2[1]); }).catch(function () { return null; })]).then(function (b) {
              if (!b[0] || (b[1] && b[1].size === b[0].size)) return;
              wrote = true;
              return fs.writeBlob(pr2[1], b[0]);
            });
          });
        }, Promise.resolve()).then(function () { if (wrote) n++; });
      }).catch(function () {});
    }, Promise.resolve()).then(function () { return n; });
  }
  // and back: a set a song from REAPER plays that this device lacks comes from beside the .rpp
  function rppKeysIn(base, pid) {
    var fs = fsApi();
    if (!fs || !base) return Promise.resolve(0);
    return rppKeysIds(pid).reduce(function (pr, id) {
      return pr.then(function () {
        var mp = C.keysMapPath(id), ap = C.keysAudioFor(mp, C.keysAudioRel(id));
        return Promise.resolve().then(function () { return fs.readBlob(mp); }).catch(function () { return null; }).then(function (have) {
          if (have) return;
          return Promise.resolve(fs.readBlob(base + "/null_jsfx_keys/" + C.keysAudioRel(id))).then(function (wav) {
            if (!wav) return;
            return Promise.resolve(fs.readBlob(base + "/null_jsfx_keys/studio/" + id + ".txt")).then(function (map) {
              if (!map) return;
              return Promise.resolve(fs.writeBlob(ap, wav)).then(function () { return fs.writeBlob(mp, map); });
            });
          });
        });
      }).catch(function () {});
    }, Promise.resolve());
  }
  // and back: a .rpp opened with such a folder beside it gives the song its tunings
  function rppTuningsIn(base, pid) {
    if (!base || !pid) return Promise.resolve(0);
    var tu = {}, n = 0, jobs = [];
    for (var k = 1; k <= C.TUN_SLOTS; k++) (function (k) {
      jobs.push(rppReadText(base + "/null_jsfx_tuning/" + C.tuningPath(k).replace(/^.*\//, "")).then(function (txt) {
        var r = txt ? C.scalaParse(txt) : null;
        if (r && r.ok) { tu[String(k)] = r.text; n++; }
      }));
    })(k);
    return Promise.all(jobs).then(function () {
      var p = C.find(data, "projects", pid);
      if (!n || !p || JSON.stringify(p.tu || null) === JSON.stringify(tu)) return 0;
      put("projects", Object.assign({}, p, { tu: tu })); save();
      if (proj && proj.id === pid) proj = C.find(data, "projects", pid);
      return n;
    });
  }
  function rppGuid() {
    var b = new Uint8Array(16);
    (window.crypto || {}).getRandomValues ? window.crypto.getRandomValues(b) : b.forEach(function (x, i) { b[i] = Math.floor(Math.random() * 256); });
    var h = Array.prototype.map.call(b, function (x) { return ("0" + x.toString(16)).slice(-2); }).join("").toUpperCase();
    return "{" + h.slice(0, 8) + "-" + h.slice(8, 12) + "-" + h.slice(12, 16) + "-" + h.slice(16, 20) + "-" + h.slice(20) + "}";
  }

  // ---------- 9e. Who has the .rpp open (RPP-RT wave RT2) ----------
  // A linked song writes "<project>.rpp.oros-lock" beside the .rpp while it
  // is open here (refreshed every minute, rpp.js lockText). A fresh lock of
  // REAPER (the orOS Studio script, RT3) or of Studio on another device,
  // or Reaper Daemon's heartbeat naming this .rpp (its bridge folder
  // mirrored by orOS Drive), makes the song read-only for REAPER: Save to
  // REAPER asks first and takes the project over. A file REAPER changed
  // meanwhile is never overwritten: Studio's version goes beside it as
  // "<project> (conflict YYYYMMDD-HHMMSS).rpp" (vault.js naming) and
  // nothing is merged (Chris: keep both).
  // RT-LOCK2 (Chris's PC test 2026-12-12): Studio writes its own file
  // "<project>.rpp.oros-studio-lock" and never REAPER's (one file written
  // by both sides let a sync put Studio's lock over REAPER's). On opening
  // and right before Save, the locks are read as the cloud has them now
  // (vault cloudNow), not as this device last pulled them; until that
  // check is done, Save waits.
  var rtLock = { pid: "", path: "", ro: false, who: "", own: false, at: 0, timer: 0, checking: false, since: 0 };
  function rtMe() {
    try { var W = window.parent !== window ? window.parent.orosContinue : null; if (W && typeof W.deviceId === "function") { var d = W.deviceId(); if (d) return String(d); } } catch (e) {}
    var k = "oros-studio-dev", v = "";
    try { v = localStorage.getItem(k) || ""; if (!v) { v = "d" + Math.random().toString(36).slice(2, 12); localStorage.setItem(k, v); } } catch (e) { v = v || "d0"; }
    return v;
  }
  function rtMeName() {
    try { var W = window.parent !== window ? window.parent.orosContinue : null; if (W && typeof W.deviceName === "function") return String(W.deviceName() || ""); } catch (e) {}
    return "";
  }
  // a file's text from the orOS disk, or from the cloud when it is there only
  function rppReadText(path) {
    var fs = fsApi();
    if (!fs) return Promise.resolve(null);
    return Promise.resolve().then(function () { return fs.readBlob(path); }).catch(function () { return null; }).then(function (blob) {
      var V = vaultApi();
      if (blob || !V || typeof V.cloudBlob !== "function") return blob;
      return Promise.resolve(V.cloudBlob(path)).catch(function () { return null; });
    }).then(function (blob) { return blob ? blob.text() : null; }).catch(function () { return null; });
  }
  // Reaper Daemon's heartbeat.json files in orOS Drive folders (a mirrored
  // "bridge" or "reaper-daemon" folder of any computer)
  var RT_BEAT_RE = /^\/internal\/Drive\/[^\/]+\/(?:reaper-daemon\/(?:bridge\/)?|bridge\/)heartbeat\.json$/i;
  function rppBeats() {
    var fs = fsApi(), V = vaultApi(), found = {};
    try { if (V && typeof V.remoteOnly === "function") (V.remoteOnly("/internal/Drive") || []).forEach(function (e) { if (RT_BEAT_RE.test(e.path)) found[e.path] = 1; }); } catch (e) {}
    if (!fs || typeof fs.ls !== "function") return Promise.resolve(Object.keys(found));
    var ls = function (p) { return Promise.resolve().then(function () { return fs.ls(p); }).catch(function () { return []; }); };
    return ls("/internal/Drive").then(function (devs) {
      return Promise.all((devs || []).filter(function (d) { return d.dir; }).slice(0, 32).map(function (d) {
        var dp = "/internal/Drive/" + d.name;
        return ls(dp).then(function (list) {
          (list || []).forEach(function (x) {
            if (!x.dir) return;
            if (/^bridge$/i.test(x.name)) found[dp + "/" + x.name + "/heartbeat.json"] = 1;
            if (/^reaper-daemon$/i.test(x.name)) { found[dp + "/" + x.name + "/heartbeat.json"] = 1; found[dp + "/" + x.name + "/bridge/heartbeat.json"] = 1; }
          });
        });
      }));
    }).then(function () { return Object.keys(found).slice(0, 16); });
  }
  // a lock's text: as the cloud has it now (fresh), else as this device has it
  function rppLockText(path, fresh) {
    var V = vaultApi();
    if (!fresh || !V || typeof V.cloudNow !== "function") return rppReadText(path);
    return Promise.resolve(V.cloudNow(path)).catch(function () { return null; }).then(function (blob) {
      return blob ? blob.text() : rppReadText(path);
    });
  }
  // → { who } when REAPER or another device has the .rpp open now, else null
  // (fresh: read the locks as the cloud has them now)
  function rppOpenElsewhere(R, path, fresh) {
    var now = Date.now();
    return Promise.all([rppLockText(R.lockPath(path), fresh), rppLockText(R.studioLockPath(path), fresh)]).then(function (two) {
      var o = R.elsewhere(two[0], two[1], rtMe(), now, rtLock.since && rtLock.path === path ? { since: rtLock.since } : null);
      if (o) return { who: o.by === "reaper" ? "REAPER" : o.who || t("rt.other") };
      return rppBeats().then(function (list) {
        return Promise.all(list.map(rppReadText)).then(function (texts) {
          return texts.some(function (x) { var b = x ? R.beatState(x, path, now) : null; return b && b.fresh; }) ? { who: "REAPER" } : null;
        });
      });
    });
  }
  function rppLockWrite(R) {
    var fs = fsApi(), path = rtLock.path, now = Date.now();
    if (!fs || !path) return Promise.resolve(false);
    if (!rtLock.at) rtLock.at = now;
    return Promise.resolve(fs.writeBlob(R.studioLockPath(path), new Blob([R.lockText("studio", rtMe(), rtMeName(), rtLock.at, now, !!rtLock.since)], { type: "application/json" })))
      .then(function () { return true; }, function () { return false; });
  }
  // the song opened: who else has its .rpp? (nobody: the lock is ours)
  function rppLockCheck() {
    var link = rppLink(), pid = proj && proj.id;
    if (!link || !fsApi()) return Promise.resolve();
    clearInterval(rtLock.timer);
    rtLock = { pid: pid, path: link.path, ro: false, who: "", own: false, at: 0, timer: 0, checking: true, since: 0 };
    var R;
    return rppApi().then(function (api) { R = api; return rppOpenElsewhere(R, link.path, true); }).then(function (o) {
      if (rtLock.pid !== pid || !proj || proj.id !== pid) return;
      rtLock.checking = false;
      if (o) { rtLock.ro = true; rtLock.who = o.who; rppUi(); showToast(t("rt.ro", { who: o.who })); rppWatch(R, pid); return; }
      return rppLockTake(R);
    }).catch(function () { if (rtLock.pid === pid) rtLock.checking = false; });
  }
  // read-only: every minute, has the other side let go? (then a toast)
  function rppWatch(R, pid) {
    clearInterval(rtLock.timer);
    rtLock.timer = setInterval(function () {
      if (rtLock.pid !== pid || rtLock.own || !rtLock.ro) return;
      rppOpenElsewhere(R, rtLock.path, false).then(function (o) {
        if (o || rtLock.pid !== pid || rtLock.own || !rtLock.ro) return;
        clearInterval(rtLock.timer); rtLock.timer = 0; rtLock.ro = false; rtLock.who = "";
        rppUi(); showToast(t("rt.free"));
        rppLockTake(R);
      }).catch(function () {});
    }, R.LOCK_BEAT);
  }
  // took: Save's «Take over» (the REAPER session open now stops counting)
  function rppLockTake(R, took) {
    var pid = rtLock.pid;
    if (took) rtLock.since = Date.now();
    rtLock.ro = false; rtLock.who = ""; rtLock.own = true; rtLock.checking = false;
    clearInterval(rtLock.timer);
    rtLock.timer = setInterval(function () { rppLockBeat(R, pid); }, R.LOCK_BEAT);
    rppUi();
    return rppLockWrite(R);
  }
  // every minute: still ours? (someone may have taken it over) then the beat
  function rppLockBeat(R, pid) {
    if (rtLock.pid !== pid || !rtLock.own) return;
    rppOpenElsewhere(R, rtLock.path, false).then(function (o) {
      if (rtLock.pid !== pid || !rtLock.own) return;
      if (o) {
        clearInterval(rtLock.timer); rtLock.own = false; rtLock.ro = true; rtLock.who = o.who;
        rppLockDrop(R, rtLock.path);
        rppUi(); showToast(t("rt.taken", { who: rtLock.who }));
        rppWatch(R, pid);
        return;
      }
      return rppLockWrite(R);
    }).catch(function () {});
  }
  // our lock goes (only while it is still ours)
  function rppLockDrop(R, path) {
    var fs = fsApi();
    if (!fs || !R || typeof fs.rm !== "function" || !path) return;
    rppReadText(R.studioLockPath(path)).then(function (lt) {
      var st = lt ? R.lockState(lt, rtMe(), Date.now()) : null;
      if (st && st.mine) return fs.rm(R.studioLockPath(path));
    }).catch(function () {});
  }
  // the song closes: our lock goes (only while it is still ours)
  function rppLockRelease() {
    clearInterval(rtLock.timer);
    var was = rtLock, R = window.StudioRpp;
    rtLock = { pid: "", path: "", ro: false, who: "", own: false, at: 0, timer: 0, checking: false, since: 0 };
    if (!was.own) return;
    rppLockDrop(R, was.path);
  }
  // a themed yes/no (R14: no native confirm)
  var rtAskFn = null;
  function rtAsk(text, yes, fn) {
    rtAskFn = fn;
    $("rt-text").textContent = text;
    $("rt-yes").textContent = yes || "";
    $("rt-yes").hidden = !yes;
    $("rt-no").textContent = t(yes ? "btn.cancel" : "btn.close");
    showDlg("rt-dlg");
    $("rt-no").focus();
  }
  // ---------- 9f. The project's size and the cloud's free space (RT4) ----------
  // The .rpp and every media file the song uses, against the free space
  // of the person's cloud (Dropbox's 2 GB on the free plan): said when a
  // song is linked and it may not fit, and in full by the action
  // rppInfo. Numbers only: no paid plan is offered.
  function mbText(n) { return (Math.round((n || 0) / 104857.6) / 10).toLocaleString(LANG === "el" ? "el-GR" : "en-US") + " MB"; }
  function rppSizes(pid, path) {
    var fs = fsApi(), V = vaultApi(), seen = {}, paths = [path];
    C.ofProject(data, "sources", pid).forEach(function (x) { if (x.path && !seen[x.path]) { seen[x.path] = 1; paths.push(x.path); } });
    var od = {};
    try { if (V && typeof V.remoteOnly === "function") (V.remoteOnly(path.replace(/\/[^\/]*$/, "")) || []).concat(V.remoteOnly("/internal/Drive") || []).forEach(function (e) { od[e.path] = e.s || 0; }); } catch (e) {}
    return Promise.all(paths.map(function (p) {
      if (Object.prototype.hasOwnProperty.call(od, p)) return Promise.resolve({ p: p, n: od[p] });
      return Promise.resolve().then(function () { return fs.stat(p); }).then(function (st) { return { p: p, n: st && st.size || 0 }; }, function () { return { p: p, n: -1 }; });
    })).then(function (list) {
      var ok = list.filter(function (x) { return x.n >= 0; }).sort(function (a, b) { return b.n - a.n; });
      return { total: ok.reduce(function (a, x) { return a + x.n; }, 0), files: ok, missing: list.length - ok.length };
    });
  }
  function rppSpace() {
    var S = syncApi();
    if (!S || typeof S.cloudSpace !== "function") return Promise.resolve(null);
    return Promise.resolve().then(function () { return S.cloudSpace(); }).catch(function () { return null; });
  }
  // → { text, big } for the song's .rpp
  function rppSizeText(pid, path) {
    return Promise.all([rppSizes(pid, path), rppSpace()]).then(function (r) {
      var z = r[0], sp = r[1], lines = [t("rt.size", { n: mbText(z.total), k: z.files.length })];
      z.files.slice(0, 5).forEach(function (x) { lines.push("· " + x.p.replace(/^.*\//, "") + ": " + mbText(x.n)); });
      if (z.missing) lines.push(t("rt.sizeMissing", { n: z.missing }));
      var big = !!(sp && sp.free != null && z.total > sp.free);
      lines.push(sp && sp.free != null ? t("rt.space", { free: mbText(sp.free), total: mbText(sp.total) }) : t("rt.noSpace"));
      if (big) lines.push(t("rt.tooBig"));
      return { text: lines.join("\n"), big: big };
    });
  }
  function rppInfo() {
    var link = rppLink();
    if (!link || !fsApi()) return false;
    rppSizeText(proj.id, link.path).then(function (r) { rtAsk(r.text, "", null); });
    return true;
  }

  // Studio's version beside the file REAPER changed: free conflict name
  function rppConflictCopy(R, path, text) {
    var fs = fsApi(), d = new Date();
    var free = function (n) {
      var cand = R.conflictName(path, d, n);
      if (n > 20 || typeof fs.stat !== "function") return Promise.resolve(cand);
      return Promise.resolve().then(function () { return fs.stat(cand); }).then(function () { return free(n + 1); }, function () { return cand; });
    };
    return free(0).then(function (cp) {
      return Promise.resolve(fs.writeBlob(cp, new Blob([text], { type: "text/plain" }))).then(function () { return cp; });
    });
  }

  // Target { openFile: { token } }: an .orosstudio (or an audio or MIDI
  // file) from the system's "Open with" (shell fileopen.js), taken once
  // from the shell and opened as a picked file is.
  function openFileTarget(o) {
    var f = null;
    try {
      var w = window.parent;
      if (o && typeof o.token === "string" && w && w !== window && typeof w.__orosTakeFile === "function")
        f = w.__orosTakeFile(o.token);
    } catch (e) { f = null; }
    if (f) routeFiles([f]);
  }
  function openTarget(tg) {
    if (!tg || typeof tg !== "object") return;
    if (tg.edit || tg.editUndo) { assistRun(tg); return; }
    // a search hit (search.js)
    if (typeof tg.project === "string") { var hit = C.find(data, "projects", tg.project); if (hit) openProject(hit); return; }
    // the single app's icon shortcuts (solo.js SOLO-ST)
    if (tg.newSong === true) { newProject(); if (!(Pocket && Pocket.isOpen()) && touchOnly()) openPocket(); return; }
    if (tg.pocket === true) { if (!(Pocket && Pocket.isOpen())) openPocket(); return; }
    if (tg.openFile) openFileTarget(tg.openFile);
    // a file from orOS Files by its path (fileopen.js INSIDE): a REAPER project, or an .orosstudio
    if (typeof tg.openPath === "string" && /^\/internal\/./.test(tg.openPath) && tg.openPath.indexOf("..") < 0) {
      if (/\.(rpp|orosstudio)$/i.test(tg.openPath)) { importPath(tg.openPath, ""); return; }
      var fs = fsApi(), nm = tg.openPath.replace(/^.*\//, "");       // audio and MIDI: imported as before
      if (fs) Promise.resolve(fs.readBlob(tg.openPath)).then(function (b) {
        if (b) routeFiles([b instanceof File && b.name === nm ? b : new File([b], nm, { type: b.type || "" })]);
      }, function () { showToast(t("oros.bad", { name: nm })); });
    }
  }
  window.__orosOpenAt = openTarget;

  // The Assistant's changes (AS-EDIT, assist.js), loaded on the first
  // request with commands.js.
  window.StudioAssistHost = {
    t: t, toast: showToast, undoToast: undoToast,
    data: function () { flush(); return data; },
    pid: function () { return proj ? proj.id : ""; },
    busy: function () { return recording || !!(drag || rdrag || adrag) || !!(Roll && Roll.busy()); },
    open: function (id) { var p = C.find(data, "projects", id); if (p) openProject(p); },
    // create: a file as a new project; rm: files an undone create wrote
    importFile: importPath,
    aiFile: aiFile,          // G-S4: stems / tomidi of an audio file → [{ name, blob }]
    rm: function (paths) {
      var fs = fsApi();
      if (fs && typeof fs.rm === "function") (paths || []).forEach(function (p) { try { Promise.resolve(fs.rm(p)).catch(function () {}); } catch (e) {} });
    },
    // GX-3: the open project's mix as Export makes it, once its sounds are
    // loaded (up to 30 s) → { name, blob } | null
    // G-S2: the open project measured, once its sounds are loaded (up to 30 s)
    measure: function (each) {
      return new Promise(function (ok) {
        var tries = 0;
        (function go() {
          if (!proj) { ok(null); return; }
          if (projClips().some(function (c) { return !C.isMidi(c) && !buffers[c.s]; }) && tries++ < 60) { setTimeout(go, 500); return; }
          exportWhy = "";
          measureNow(each).then(function (x) { if (!x && !exportWhy) exportWhy = "empty"; ok(x); }, function (e) { exportWhy = whyOf(e); ok(null); });
        })();
      });
    },
    // LD-MATCH: the open project's Maximizer set to a target (commands.js
    // matchGoal), once its sounds are loaded (up to 30 s) → { ok, line } | { why }
    match: function (st) {
      return new Promise(function (ok) {
        var tries = 0;
        (function go() {
          if (!proj) { ok({ why: "empty" }); return; }
          if (projClips().some(function (c) { return !C.isMidi(c) && !buffers[c.s]; }) && tries++ < 60) { setTimeout(go, 500); return; }
          var CM = window.StudioCommands, goal = CM && CM.matchGoal ? CM.matchGoal(st) : { i: -14, tp: -1 };
          if (ld.match) { ok({ why: "busy" }); return; }
          if (st.target === "custom" && JSON.stringify(C.normLt(proj.lt)) !== JSON.stringify(goal)) setProject({ lt: goal });
          matchTarget(goal, { add: true }).then(function (x) {
            if (!x.ok) { ok(x); return; }
            ok({ ok: true, line: "matched " + (proj ? proj.name || "" : "") + ": " + r2(x.i) + " LUFS (target " + goal.i + "), true peak " + r2(x.tp) + " dBTP, Maximizer Input Gain " + x.g0 + " -> " + x.g1 + " dB in " + x.n + " passes" +
                 (x.end === "hi" ? "; Input Gain is at +12 dB, the tracks or the master need to be louder" : x.end === "lo" ? "; Input Gain is at -12 dB, the tracks or the master need to be quieter" : "") + (x.added ? "; a NULL Maximizer was added at the end of the master" : "") });
          });
        })();
      });
    },
    // G-S3: an effect Studio can add there (true while the catalog loads)
    fxKnown: function (id, ch) {
      var cat = FX.catalog();
      if (!cat) return true;
      var e = cat.filter(function (x) { return x.id === id; })[0];
      return !!e && !(e.category === "MIDI" && (ch.master || ch.clip));
    },
    // D10: st (the export step) may ask for stems, some tracks, dry or a
    // region (commands.js exportPlan) → [{ name, blob }] then
    exportAs: function (fmt, st) {
      return new Promise(function (ok) {
        var tries = 0;
        (function go() {
          if (!proj) { ok(null); return; }
          var miss = projClips().some(function (c) { return !C.isMidi(c) && !buffers[c.s]; });
          if (miss && tries++ < 60) { setTimeout(go, 500); return; }
          var CM = window.StudioCommands, plan = st && CM && CM.exportPlan ? CM.exportPlan(data, proj.id, st) : { tracks: null, region: null };
          if (plan.err) { exportWhy = "args"; ok(null); return; }
          var rg = plan.region ? { a: plan.region.a, b: plan.region.b, n: plan.region.n || "" } : null;
          // SX2: the podcast episode's own MP3 (podcastui.js epFile)
          if (st && st.episode === "on") {
            if (!Pod || typeof Pod.epFile !== "function") { exportWhy = "notEpisode"; ok(null); return; }
            Pod.epFile().then(function (x) { if (x && x.blob) ok(x); else { exportWhy = (x && x.why) || "encode"; ok(null); } });
            return;
          }
          if (!plan.tracks) { doExport("capture", fmt, ok, rg, st && st.bits, st && fmt === "mp3" ? { kbps: st.kbps, mono: st.ch === 1, chapters: st.chapters === "on" } : null); return; }
          var r = rg || C.exportRange(proj, projClips());
          if (r.b - r.a < C.MIN_LEN) { exportWhy = "empty"; ok(null); return; }
          var base = (proj.name || t("proj.untitled")) + (rg && rg.n ? " " + rg.n : "");     // Claude's folder holds other songs' stems too
          makeStems(plan.tracks, r, plan.dry, base, null).then(function (fl) {
            ok(fl.map(function (f) { return { name: C.fileName(base + " " + f.name.replace(/\.wav$/, ""), "wav"), blob: f.blob }; }));
          }, function (e) { exportWhy = whyOf(e); ok(null); });
        })();
      });
    },
    exportWhy: function () { return exportWhy || "error"; },
    // next = the whole data; withUndo = the open project changed (one
    // step of Studio's own Undo).
    set: function (next, withUndo) {
      if (withUndo) {
        undoStack.push(snapshot());
        if (undoStack.length > MAX_UNDO) undoStack.shift();
        redoStack = [];
      }
      data = next;
      if (proj) proj = C.find(data, "projects", proj.id);
      if (!proj) { openProject(null); save(); return; }
      fixSelection();
      save();
      renderAll();
      FX.render();
      replayIfPlaying();
      if ($("proj-dlg").open) renderProjects();
      if ($("track-dlg").open) renderTrackDlg();
    }
  };
  var assistP = null;
  function assistLoad() {
    if (window.StudioAssist) return Promise.resolve(window.StudioAssist);
    if (!assistP) {
      var load = function (f) {
        return new Promise(function (ok, fail) {
          var s = document.createElement("script");
          s.src = f + "?v=" + VER;
          s.onload = ok; s.onerror = function () { fail(new Error(f)); };
          document.head.appendChild(s);
        });
      };
      assistP = (window.orosRecipes ? Promise.resolve() : load("../recipes/core.js"))
        .then(function () { return window.StudioCompose ? null : load("compose.js"); })     // D12: the commands' composer
        .then(function () { return window.StudioTheory ? null : load("theory.js"); })       // TH-1: the commands' score check
        .then(function () { return load("commands.js"); }).then(function () { return load("assist.js"); }).then(function () {
          if (!window.StudioAssist) throw new Error("assist");
          return window.StudioAssist;
        });
      assistP.catch(function () { assistP = null; });
    }
    return assistP;
  }
  // { edit: { key, chat, docs, steps } } | { editUndo: { key, tok } }
  function assistRun(tg) {
    assistLoad().then(function (A) {
      if (tg.edit) A.edit(tg.edit); else A.undo(tg.editUndo);
    }, function () { showToast(t("as.bad")); });
  }

  // ---------- Clip actions (STUDIO-DAW D6: on the selection) ----------
  // The selection: selClip (the clip the bar shows) and more clips; a
  // clip of a group brings the group. selMore counts only while its
  // anchor is still selClip (code that picks a clip resets it that way).
  var selMore = { anchor: "", ids: {} };
  function selIds() {
    if (!selClip || !C.find(data, "clips", selClip)) return [];
    var out = [selClip];
    if (selMore.anchor === selClip) Object.keys(selMore.ids).forEach(function (id) { if (id !== selClip && C.find(data, "clips", id)) out.push(id); });
    return out;
  }
  function selClips() { return selIds().map(function (id) { return C.find(data, "clips", id); }); }
  function isSel(id) { return selIds().indexOf(id) >= 0; }
  function groupOf(c) { return c.grp ? projClips().filter(function (x) { return x.grp === c.grp; }) : [c]; }
  function newGroup() { return Math.random().toString(36).slice(2, 10) || "g1"; }
  function selectClip(c, add) {
    var ids = add ? selIds() : [];
    groupOf(c).forEach(function (x) { if (ids.indexOf(x.id) < 0) ids.push(x.id); });
    setSel(ids, c.id);
  }
  function setSel(ids, main) {
    selClip = main || ids[0] || "";
    selMore = { anchor: selClip, ids: {} };
    ids.forEach(function (id) { if (id !== selClip) selMore.ids[id] = 1; });
    var c = selClip && C.find(data, "clips", selClip);
    if (c) selTrack = c.t;
    if (c && C.isMidi(c) && Roll && Roll.docked() && Roll.clipId() && Roll.clipId() !== c.id) Roll.follow(c.id);   // STUDIO-DAW D5
  }
  function toggleSel(c) {
    var g = groupOf(c).map(function (x) { return x.id; });
    setSel(selIds().filter(function (id) { return g.indexOf(id) < 0; }));
  }
  function cursor() { return playing ? position() : playhead; }
  function selectedClip() {
    var c = selClip ? C.find(data, "clips", selClip) : null;
    if (!c) showToast(t("toast.noClip"));
    return c;
  }
  function roomFor(n) {
    if (allClips().length + n > C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); return false; }
    return true;
  }
  // S: the selected clips under the cursor, or with none selected every clip under it
  function splitSel() {
    var pos = cursor(), list = selIds().length ? selClips() : projClips();
    splitList(list, [pos]);
  }
  // Shift+S: at both edges of the time selection (the loop region)
  function splitRange() {
    var lp = proj && proj.loop;
    if (!lp || !(lp.b - lp.a >= C.MIN_LEN)) { showToast(t("ed.noRange")); return; }
    splitList(selIds().length ? selClips() : projClips(), [lp.a, lp.b]);
  }
  function splitList(list, cuts) {
    list = list.filter(function (c) { return c.lk !== 1; });   // R1: locked clips stay whole
    var hit = list.filter(function (c) { return cuts.some(function (x) { return x > c.at + C.MIN_LEN && x < C.clipEnd(c) - C.MIN_LEN; }); });
    if (!hit.length) { showToast(t("toast.noSplit")); return; }
    if (!roomFor(hit.length * cuts.length)) return;
    var keep = [];
    edit(function () {
      hit.forEach(function (c) {
        var cur = [c];
        cuts.forEach(function (x) {
          var next = [];
          cur.forEach(function (y) {
            var parts = C.splitClip(y, x, C.newId("c", Math.random));
            if (parts) { put("clips", parts[0]); put("clips", parts[1]); next.push(parts[0], parts[1]); } else next.push(y);
          });
          cur = next;
        });
        var after = cur.filter(function (y) { return y.at >= cuts[0] - 1e-6; })[0];
        if (after) keep.push(after.id);
      });
      setSel(keep);
    });
  }
  function dupSel() {
    var list = selClips();
    if (!list.length) { showToast(t("toast.noClip")); return; }
    if (!roomFor(list.length)) return;
    var a = Infinity, b = 0, grp = {}, ids = [];
    list.forEach(function (c) { a = Math.min(a, c.at); b = Math.max(b, C.clipEnd(c)); });
    edit(function () {
      list.forEach(function (c) {
        var n = Object.assign({}, c, { id: C.newId("c", Math.random), at: c.at + (b - a) });
        if (c.grp) { grp[c.grp] = grp[c.grp] || newGroup(); n.grp = grp[c.grp]; }
        put("clips", n); ids.push(n.id);
      });
      setSel(ids);
    });
  }
  // Delete the selection; with ripple editing the clips after it move up
  function delSel() {
    var all = selClips();
    if (!all.length) { if (!razorDel(false)) showToast(t("toast.noClip")); return; }
    var list = unlocked(all);
    if (!list.length) return;
    edit(function () {
      list.sort(function (x, y) { return y.at - x.at; }).forEach(function (c) {
        remove("clips", c.id);
        rippleAfter(C.clipEnd(c), c.len, [c.t]);
      });
      setSel([]);
    });
    undoToast(list.length > 1 ? t("ed.deletedN", { n: list.length }) : t("toast.clipDeleted"), undo);
  }
  function rippleAfter(from, d, tids) {
    if (!prefs.rip) return;
    var list = projClips().filter(function (x) { return prefs.rip === "all" || tids.indexOf(x.t) >= 0; });
    C.ripple(list, from, d).forEach(function (x) { put("clips", x); });
  }
  // Delete with no clip selected and a time selection: what lies inside it
  // goes from the selected track (Shift: from every track)
  function razorDel(all) {
    var lp = proj && proj.loop;
    if (!lp || !(lp.b - lp.a >= C.MIN_LEN) || (!all && !selTrack)) return false;
    var tids = all ? tracks().map(function (x) { return x.id; }) : [selTrack];
    var hit = projClips().filter(function (c) { return tids.indexOf(c.t) >= 0 && c.lk !== 1 && c.at < lp.b && C.clipEnd(c) > lp.a; });
    if (!hit.length) return false;
    if (!roomFor(hit.length)) return true;
    edit(function () {
      hit.forEach(function (c) {
        var cur = c, keep = [];
        var p1 = C.splitClip(cur, lp.a, C.newId("c", Math.random));
        if (p1) { keep.push(p1[0]); cur = p1[1]; }
        var p2 = C.splitClip(cur, lp.b, C.newId("c", Math.random));
        if (p2) { keep.push(p2[1]); cur = p2[0]; }
        remove("clips", c.id);
        keep.forEach(function (x) { put("clips", x); });
      });
      rippleAfter(lp.b, lp.b - lp.a, tids);
      setSel([]);
    });
    undoToast(t("ed.cut"), undo);
    return true;
  }
  function groupSel(on) {
    var list = selClips();
    if (on && list.length < 2) { showToast(t("ed.groupTwo")); return; }
    if (!list.length) { showToast(t("toast.noClip")); return; }
    var g = newGroup();
    edit(function () { list.forEach(function (c) { var n = Object.assign({}, c); if (on) n.grp = g; else delete n.grp; put("clips", n); }); });
    live(on ? t("ed.grouped", { n: list.length }) : t("ed.ungrouped"));
  }
  // F: fade in to the cursor; Shift+F: fade out from it
  function fadeToCursor(kind) {
    var pos = cursor(), list = selClips().filter(function (c) { return pos > c.at && pos < C.clipEnd(c); });
    if (!list.length) { showToast(t("toast.noSplit")); return; }
    edit(function () { list.forEach(function (c) { put("clips", C.setFade(c, kind, kind === "fi" ? pos - c.at : C.clipEnd(c) - pos)); }); });
  }
  function toggleSnap() {
    if (prefs.snap !== "off") { prefs.snapOn = prefs.snap; prefs.snap = "off"; } else prefs.snap = prefs.snapOn || "beat";
    savePrefs(); renderTransport();
    live(t("snap.lbl") + ": " + t("snap." + prefs.snap));
  }
  function nudgeSel(dir) {
    var all = selClips();
    if (!all.length) return false;
    var list = unlocked(all);
    if (!list.length) return true;
    var step = C.gridStepAt(tmap(), list[0].at, prefs.snap) || 0.01, d = dir * step;
    list.forEach(function (c) { d = Math.max(d, -c.at); });
    if (!d) return true;
    edit(function () { list.forEach(function (c) { put("clips", C.moveClip(c, c.at + d)); }); }, burst("nudge", {}));
    return true;
  }
  function reverseSel() {
    var list = selClips().filter(function (c) { return !C.isMidi(c); });
    if (!list.length) { showToast(t("toast.noClip")); return; }
    edit(function () {
      list.forEach(function (c) {
        var src = sourceOf(c.s), dur = src ? src.dur : 0, n = Object.assign({}, c);
        if (c.rv === 1) delete n.rv; else n.rv = 1;
        delete n.sm;                                   // R4: stretch markers belong to one direction
        if (dur > 0 && c.lp !== 1) n.off = Math.max(0, Math.round((dur - c.off - c.len * C.clipRate(c)) * 1e6) / 1e6);   // the same piece of the file
        put("clips", C.normClip(n));
      });
    });
  }
  function clipPeak(c) {
    var buf = buffers[c.s];
    if (!buf) return 0;
    var sr = buf.sampleRate, n = buf.length, a = 0, b = n;
    if (c.lp !== 1) {
      a = Math.floor(c.off * sr); b = Math.ceil((c.off + c.len * C.clipRate(c)) * sr);
      if (c.rv === 1) { var a2 = n - b; b = n - a; a = a2; }
      a = clamp(a, 0, n); b = clamp(b, a, n);
    }
    var pk = 0;
    for (var ch = 0; ch < buf.numberOfChannels; ch++) {
      var d = buf.getChannelData(ch);
      for (var i = a; i < b; i++) { var v = d[i] < 0 ? -d[i] : d[i]; if (v > pk) pk = v; }
    }
    return pk;
  }
  function normalizeSel() {
    var list = selClips().filter(function (c) { return !C.isMidi(c) && buffers[c.s]; });
    if (!list.length) { showToast(t("toast.noClip")); return; }
    edit(function () {
      list.forEach(function (c) { var g = C.normalizeGain(clipPeak(c), 0); if (g !== null) put("clips", Object.assign({}, c, { gain: g })); });
    });
    live(t("ed.normalized"));
  }
  function glueSel() {
    var list = selClips(), n = C.glue(list, C.newId("c", Math.random));
    if (!n) { showToast(t("ed.noGlue")); return; }
    edit(function () { list.forEach(function (c) { remove("clips", c.id); }); put("clips", C.normClip(n)); setSel([n.id]); });
  }
  function setClip(fields, field) {
    var c = selClip ? C.find(data, "clips", selClip) : null;
    if (!c) return;
    edit(function () { put("clips", C.normClip(Object.assign({}, c, fields))); }, burst(field + c.id));
  }
  // Clip properties (D6): playrate, pitch, loop, reverse, fades, pan, take FX
  function openItem() {
    var c = selectedClip();
    if (!c) return;
    renderItem();
    showDlg("item-dlg");
  }
  function renderItem() {
    var c = selClip ? C.find(data, "clips", selClip) : null;
    if (!c) { if ($("item-dlg").open) hideDlg("item-dlg"); return; }
    var midi = C.isMidi(c);
    $("item-title").textContent = clipName(c);
    [].forEach.call(document.querySelectorAll("#item-dlg .audio-only"), function (n) { n.hidden = midi; });
    function v(id, x) { if (document.activeElement !== $(id)) $(id).value = String(x); }
    v("it-rate", C.clipRate(c)); v("it-st", c.st || 0); v("it-pan", c.pan || 0); v("it-gain", c.gain);
    v("it-fi", c.fi); v("it-fo", c.fo); v("it-fis", c.fis || "lin"); v("it-fos", c.fos || "lin");
    $("it-pp").checked = c.pp === 1; $("it-lp").checked = c.lp === 1; $("it-rv").checked = c.rv === 1;
    $("it-fm").checked = c.fm === 1; $("it-fm").disabled = !c.st; $("it-ft").checked = c.ft === 1;
    $("it-pan-out").textContent = panTxt(c.pan || 0);
    $("it-gain-out").textContent = dbTxt(c.gain);
    var n = (c.fx || []).length;
    $("it-fx").textContent = t("ed.takeFx") + (n ? " (" + n + ")" : "");
  }
  function itemField(field, raw) {
    var c = selClip ? C.find(data, "clips", selClip) : null;
    if (!c) return;
    var f = {};
    if (field === "rate") { var r = parseFloat(raw); if (!isFinite(r)) return renderItem(); f.r = clamp(r, C.MIN_RATE, C.MAX_RATE); }
    else if (field === "st") { var st = parseFloat(raw); if (!isFinite(st)) return renderItem(); f.st = clamp(st, -24, 24); }
    else if (field === "pp" || field === "lp" || field === "rv" || field === "fm" || field === "ft") f[field] = raw ? 1 : 0;
    if (field === "ft" && raw) f.pp = 1;               // D9: following the tempo keeps the pitch
    else if (field === "pan" || field === "gain" || field === "fi" || field === "fo") f[field] = parseFloat(raw) || 0;
    else if (field === "fis" || field === "fos") f[field] = raw;
    var n = Object.assign({}, c, f), src = C.isMidi(c) ? null : sourceOf(c.s);
    if (field === "rv" && !!raw !== (c.rv === 1) && src && c.lp !== 1) n.off = Math.max(0, src.dur - c.off - c.len * C.clipRate(c));
    n = C.normClip(n);
    if (!n) return;
    if (src && (field === "rate" || field === "lp")) n = C.trimEnd(n, C.clipEnd(n), C.warpDur(n, src.dur));
    if (field === "rv" && (n.sm || n.ev || n.ep)) { delete n.sm; delete n.ev; delete n.ep; n = C.normClip(n); showToast(t("sm.dropped")); }        // R4, R5: markers and envelopes belong to one direction
    if (field === "fi" || field === "fo") n = C.setFade(n, field, f[field]);
    edit(function () { put("clips", n); }, burst("it" + field + c.id));
  }

  // ---------- 9b. Loudness (meter.js, Studio wave A1) ----------
  // The live meter is an AudioWorklet on the master after its effects
  // (what the speakers get); it counts only while the song plays. Measuring
  // the song renders the mix (renderMix) and analyses it a slice at a time;
  // a file or a reference track is decoded and analysed the same way.
  var SM = window.StudioMeter;
  var LD_TARGETS = ["spotify", "apple", "youtube", "podcast", "ebu", "custom", "acx", "storytel"];
  var ld = { node: null, loading: null, live: null, cur: null, curName: "", curPid: "", ref: null, src: null, job: 0 };
  function ldNode() {
    var a = audio();
    if (ld.node) return Promise.resolve(ld.node);
    if (pmOn) return Promise.resolve(null);          // PHONE-1: no worklet in the live context (Measure the song still works)
    if (!a || !SM || !a.audioWorklet || typeof AudioWorkletNode === "undefined") return Promise.resolve(null);
    if (!ld.loading) {
      ld.loading = a.audioWorklet.addModule("meter.js").then(function () { return a.audioWorklet.addModule("meter.worklet.js"); }).then(function () {
        var n = new AudioWorkletNode(a, "studio-loudness", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
                                                             channelCount: 2, channelCountMode: "explicit", channelInterpretation: "speakers" });
        var mute = a.createGain(); mute.gain.value = 0;   // a worklet runs only while it reaches the output
        analyser.connect(n); n.connect(mute); mute.connect(a.destination);
        n.port.onmessage = function (e) { if (e.data && typeof e.data === "object") { ld.live = e.data; ldShowLive(); refMatch(); } };
        n.port.postMessage(playing ? "run" : "pause");
        ld.node = n;
        return n;
      }).then(null, function () { ld.loading = null; return null; });
    }
    return ld.loading;
  }
  function ldRun(on) {
    if (ld.node) { try { ld.node.port.postMessage(on ? "run" : "pause"); } catch (e) {} }
    if (on) ldRefStop();
  }
  function ldOk(v, lo) { return typeof v === "number" && isFinite(v) && v > (lo == null ? -70 : lo); }
  function ldNum(v, d, lo) { return ldOk(v, lo) ? numTxt(v, d) : "–"; }
  function ldTarget() {
    var s = $("loud-dlg").open ? $("ld-target").value : "";
    if (LD_TARGETS.indexOf(s) >= 0) return s;
    return LD_TARGETS.indexOf(prefs.ldT) >= 0 ? prefs.ldT : "spotify";
  }
  function ldName(id) {
    if (id === "custom") return t("ld.customName");
    if (SM.SPECS[id]) return SM.SPECS[id].name;
    var p = SM.PLATFORMS.filter(function (x) { return x.id === id; })[0];
    return (p && p.name) || t("ld.t." + id).replace(/\s*\(.*\)\s*$/, "");
  }
  function ldShowLive() {
    var r = ld.live;
    if (!$("loud-dlg").open) return;
    $("ld-m").textContent = r ? ldNum(r.m, 1) : "–";
    $("ld-s").textContent = r ? ldNum(r.s, 1) : "–";
    $("ld-i").textContent = r ? ldNum(r.i, 1) : "–";
    $("ld-lra").textContent = r && ldOk(r.i) ? numTxt(r.lra, 1) : "–";
    $("ld-tp").textContent = r && r.tp > 0 ? numTxt(SM.db(r.tp), 1) : "–";
    if (!ld.cur) ldVerdict();
  }
  function ldLine(ul, cls, text) {
    var li = el("li", cls), mk = el("span", "ld-mark", cls === "ok" ? "\u2713" : cls === "bad" ? "\u2717" : cls === "warn" ? "!" : "\u2192");
    mk.setAttribute("aria-hidden", "true");
    li.appendChild(mk); li.appendChild(el("span", "", text));
    ul.appendChild(li);
    return li;
  }
  // what the chosen target says about the measured song (or file), else the live numbers
  function ldVerdict() {
    var id = ldTarget(), name = ldName(id), out = $("ld-verdict"), ul = $("ld-checks");
    ul.textContent = ""; ul.hidden = true;
    if (SM.SPECS[id]) {
      if (!ld.cur) { out.textContent = t("ld.v.spec", { p: name }); return; }
      var rows = SM.check(ld.cur, id), s = SM.SPECS[id], bad = 0;
      rows.forEach(function (c) {
        if (!c.ok) bad++;
        var v = c.k === "dur" ? numTxt(c.v / 60, 1) : c.k === "clip" ? String(c.v) : ldNum(c.v, c.k === "head" || c.k === "tail" || c.k === "zero" ? 2 : 1, -Infinity);
        var li = ldLine(ul, c.ok ? "ok" : "bad", t("ld.c." + c.k, { v: v, lo: c.lo == null ? "" : numTxt(c.lo, 1), hi: c.k === "dur" ? numTxt(c.hi / 60, 0) : numTxt(c.hi, c.k === "clip" ? 0 : 1) }));
        if (!c.ok && typeof c.at === "number" && c.at >= 0 && proj && ld.curPid === proj.id) {     // go to the problem (wave A3)
          var go = el("button", "link-btn", t("ld.go")), at = (ld.curFrom || 0) + c.at;
          go.type = "button";
          go.addEventListener("click", function () { if (playing) pause(); playhead = Math.max(0, at - 1); closeLoudness(); renderPlayhead(); followPlayhead(playhead); });
          li.appendChild(go);
        }
      });
      // a book part is brought to -20 dBFS by Normalise all, so the hint names the same target
      var to = proj && proj.bk ? NORM_TO : (s.rms[0] + s.rms[1]) / 2, g = SM.gainFor(ld.cur, id, to);
      if (g && !rows[0].ok) {
        ldLine(ul, "", t("ld.c.gain", { to: numTxt(to, 1), g: (g.gain > 0 ? "+" : "") + numTxt(g.gain, 1) }));
        if (g.limit) ldLine(ul, "warn", t("ld.c.limit", { hi: numTxt(s.peak, 1) }));
        if (g.noisy) ldLine(ul, "warn", t("ld.c.noisy", { f: numTxt(g.floor, 1) }));
      }
      ul.hidden = false;
      out.textContent = bad ? t(bad === 1 ? "ld.v.specBad1" : "ld.v.specBad", { n: bad, p: name }) : t("ld.v.specOk", { p: name });
      return;
    }
    var rep = ld.cur || (ld.live && ldOk(ld.live.i) ? { i: ld.live.i, tp: ld.live.tp > 0 ? SM.db(ld.live.tp) : -Infinity } : null);
    if (id === "custom") {                                                       // LD-MATCH: the song's own target
      var lt = ldLt();
      if (!rep || !ldOk(rep.i)) { out.textContent = t("ld.v.cNone", { to: numTxt(lt.i, 1) }); return; }
      var cg = Math.round((rep.i - lt.i) * 10) / 10, ctx = Math.abs(cg) <= C.MATCH_TOL ? t("ld.v.cSame") : t(cg > 0 ? "ld.v.cDown" : "ld.v.cUp", { n: numTxt(Math.abs(cg), 1) });
      if (isFinite(rep.tp) && rep.tp > lt.tp) ctx += " " + t("ld.v.peak", { n: numTxt(lt.tp, 1) });
      out.textContent = ctx;
      return;
    }
    var pf = rep ? SM.platform(rep, id) : null;
    if (!pf) { out.textContent = t("ld.v.none", { p: name }); return; }
    var n = numTxt(Math.abs(pf.gain), 1);
    var txt = pf.gain < 0 ? t("ld.v.down", { p: name, n: n }) : pf.gain > 0 ? t("ld.v.up", { p: name, n: n }) : t("ld.v.same", { p: name });
    if (pf.over) txt += " " + t("ld.v.peak", { n: numTxt(pf.tp, 0) });
    out.textContent = txt;
  }
  var LD_ROWS = [["i", 1], ["lra", 1], ["smax", 1], ["tp", 1], ["sp", 1], ["rms", 1], ["floor", 1], ["dur", 0]];
  function ldCell(rep, k, d) {
    if (!rep) return "";
    if (k === "dur") return C.fmtTime(rep.dur);
    if (k === "lra") return ldOk(rep.i) ? numTxt(rep.lra, d) : "–";
    return ldNum(rep[k], d, k === "i" || k === "smax" ? -70 : -Infinity);
  }
  function ldReport() {
    var a = ld.cur, b = ld.ref && ld.ref.rep;
    $("ld-report").hidden = !a && !b;
    $("ld-col-a").textContent = a ? ld.curName : "";
    $("ld-col-b").textContent = t("ld.colRef");
    $("ld-col-b").hidden = !b;
    var body = $("ld-rows");
    body.textContent = "";
    LD_ROWS.forEach(function (r) {
      var tr = el("tr");
      tr.appendChild(el("th", "", t("ld.r." + r[0]))).scope = "row";
      tr.appendChild(el("td", "", ldCell(a, r[0], r[1])));
      if (b) tr.appendChild(el("td", "", ldCell(b, r[0], r[1])));
      body.appendChild(tr);
    });
    $("ld-refplay").hidden = !b;
    $("ld-refdrop").hidden = !b;
    refPanel();                                                                  // E7
    ldVerdict();
  }
  function ldBusy(on) { ["ld-song", "ld-file", "ld-ref"].forEach(function (id) { $(id).disabled = on; }); }
  // chans → report, a slice at a time; done(rep) or done(null)
  function ldAnalyse(chans, rate, done) {
    var job = ++ld.job, A;
    try { A = new SM.Analysis(chans, rate); } catch (e) { done(null); return; }
    var step = function () {
      if (job !== ld.job) return;
      try { if (A.step(rate * 4)) { done(A.result()); return; } } catch (e) { done(null); return; }
      $("ld-status").textContent = (ld.pre || "") + t("ld.busy", { n: Math.floor(A.progress() * 100) });
      soon(step);
    };
    step();
  }
  // ---------- G-S2: the mix measured for Claude (edit_in_app measure) ----------
  // The open project's mix (as Export: the loop range or the whole song),
  // and with `each` every track alone through the master, measured with
  // meter.js (loudness, peaks, levels, 1/3-octave bands, stereo)
  // → { name, blob, line } | null (a JSON file and one line for the answer)
  function r2(v) { return isFinite(v) ? Math.round(v * 100) / 100 : null; }
  function measureChans(feed) {
    var A = null, S = null;
    return feed(function (chans, rate) {
      if (!A) { A = SM.Analysis.parts(rate, Math.min(2, chans.length)); S = new SM.Spectrum(rate); }
      var n = chans[0].length, o = 0;
      return new Promise(function (ok) {
        (function step() {                                  // a slice at a time: the page stays responsive
          var k = Math.min(rate * 4, n - o);
          if (k > 0) {
            var part = chans.map(function (c) { return c.subarray(o, o + k); });
            A.feed(part); S.push(part, k, 0); o += k;
          }
          if (o >= n) ok(); else soon(step);
        })();
      });
    }).then(function () {
      if (!A) return null;
      var rp = A.result(), sp = S.read();
      return { lufsI: r2(rp.i), lufsShortMax: r2(rp.smax), lufsMomentaryMax: r2(rp.mmax), lra: r2(rp.lra), truePeak: r2(rp.tp), samplePeak: r2(rp.sp),
               rms: r2(rp.rms), crest: r2(rp.sp - rp.rms), floor: r2(rp.floor), dc: r2(rp.dc), clipped: rp.clip, headSilence: r2(rp.head), tailSilence: r2(rp.tail),
               correlation: sp.corr, sideDb: sp.side, bands: sp.bands, dur: r2(rp.dur) };
    });
  }
  function measureNow(each) {
    if (!proj || !SM || !SM.Spectrum) return Promise.resolve(null);
    var clips = projClips(), r = C.exportRange(proj, clips), rate = 48000, pr = proj;
    if (r.b - r.a < C.MIN_LEN) return Promise.resolve(null);
    var isLong = mixLong(r, rate);
    var out = { format: "orosmeasure", v: 1, project: pr.name || "", from: r2(r.a), to: r2(r.b), rate: rate,
                units: "LUFS, LU, dBTP, dBFS, seconds; bands: [Hz, dBFS RMS]; sideDb: side level against mid", mix: null, tracks: [] };
    function one(only) {
      return measureChans(function (take) {
        if (isLong && !only) return mixParts(r, rate, function (chans) { return take(chans, rate); });
        return renderMix(r, rate, only).then(function (chans) { return take(chans, rate); });
      });
    }
    return one(null).then(function (m) {
      out.mix = m;
      if (!each) return;
      if (isLong) { out.note = "Over an hour: the tracks were not measured one by one."; return; }
      return tracks().reduce(function (p, tr, k) {
        return p.then(function () {
          if (!proj || proj.id !== pr.id) return;
          return one(tr.id).then(function (x) { out.tracks.push(Object.assign({ n: k + 1, name: tr.name, folder: tr.bus === 1 || undefined }, x)); });
        });
      }, Promise.resolve());
    }).then(function () {
      if (!out.mix) return null;
      var m = out.mix;
      return { name: C.fileName((pr.name || "Studio") + " measure", "json"), blob: new Blob([JSON.stringify(out, null, 1)], { type: "application/json" }),
               line: "measured " + (pr.name || "") + ": " + m.lufsI + " LUFS, true peak " + m.truePeak + " dBTP, LRA " + m.lra + " LU, crest " + m.crest + " dB, correlation " + m.correlation };
    });
  }
  function ldFinish(rep, set) {
    ldBusy(false);
    $("ld-status").textContent = rep ? "" : t("ld.fail");
    if (rep) set(rep);
    ldReport();
  }
  function ldMeasureSong() {
    var seq = proj && proj.loop.on && tracks().some(function (tr) { return !!nxOf(tr); });
    if (!proj || !(allClips().length || seq)) { $("ld-status").textContent = t("ld.empty"); return; }
    var clips = projClips(), r = C.exportRange(proj, clips);
    if (r.b - r.a < C.MIN_LEN) { $("ld-status").textContent = t("ld.empty"); return; }
    if (clips.some(function (c) { return !C.isMidi(c) && C.clipEnd(c) > r.a && c.at < r.b && !buffers[c.s]; })) { showToast(t("toast.missing")); return; }
    ldBusy(true);
    $("ld-status").textContent = t("ld.mixing");
    var pid = proj.id, name = t("ld.colSong");
    if (mixLong(r, 48000)) {                   // over an hour: measured part by part
      var A = SM.Analysis.parts(48000, 2), job = ++ld.job;
      mixParts(r, 48000, function (chans) { if (job === ld.job) A.feed(chans); },
               function (i, n) { $("ld-status").textContent = t("export.part", { i: i, n: n }); }).then(function () {
        if (job !== ld.job) return;
        ldFinish(A.result(), function (x) { if (proj && proj.id === pid) { ld.cur = x; ld.curName = name; ld.curPid = pid; ld.curFrom = r.a; } });
      }, function () { ldFinish(null); });
      return;
    }
    renderMix(r, 48000).then(function (chans) {
      var bands = bandsOfChans(chans, 48000);                                    // E7: the tonal balance
      ldAnalyse(chans, 48000, function (rep) { ldFinish(rep, function (x) { if (proj && proj.id === pid) { x.bands = bands; ld.cur = x; ld.curName = name; ld.curPid = pid; ld.curFrom = r.a; } }); });
    }, function () { ldFinish(null); });
  }
  // ---------- LD-MATCH: «Match the target» (inbox nulljsfx-20261207-lufs-1) ----------
  // The last NULL Maximizer that is on at the end of the master is set so
  // the song reaches the target: Ceiling at or under the target's true
  // peak with True Peak on, then Input Gain from the measured miss, the
  // song mixed and measured offline after each change (core.js matchStep,
  // up to 6 passes). Learn is off for those renders and is put back as it
  // was. Everything is one undo step; Stop or a failure puts it back.
  function ldLt() {
    var lt = proj && C.normLt(proj.lt);
    return lt || { i: -14, tp: -1 };
  }
  function ldGoal(id) {
    if (id === "custom") return ldLt();
    var p = SM.PLATFORMS.filter(function (x) { return x.id === id; })[0];
    return p ? { i: p.i, tp: p.tp } : null;
  }
  function matchSlot() {
    var k = -1;
    (proj ? proj.fx : []).forEach(function (f, j) { if (f.id === "maximizer" && f.on) k = j; });
    return k;
  }
  function setMasterFx(fx) { put("projects", Object.assign({}, proj, { fx: fx })); }
  function slotWith(k, s) { return proj.fx.map(function (f, j) { return j === k ? Object.assign({}, f, { s: s }) : f; }); }
  function ldMixRep(r) {
    if (mixLong(r, 48000)) {
      var A = SM.Analysis.parts(48000, 2);
      return mixParts(r, 48000, function (chans) { A.feed(chans); }).then(function () { return A.result(); });
    }
    return renderMix(r, 48000).then(function (chans) {
      return new Promise(function (ok, no) { ldAnalyse(chans, 48000, function (rep) { if (rep) ok(rep); else no(new Error("measure")); }); });
    });
  }
  // goal { i, tp }, opts { add: add a Maximizer when there is none, status(text) }
  // → Promise { ok, why, i, tp, g0, g1, n, end, added }
  function matchTarget(goal, opts) {
    opts = opts || {};
    var say = opts.status || function () {};
    if (!proj || !SM) return Promise.resolve({ why: "empty" });
    var seq = proj.loop.on && tracks().some(function (tr) { return !!nxOf(tr); });
    if (!(allClips().length || seq)) return Promise.resolve({ why: "empty" });
    var clips = projClips(), r = C.exportRange(proj, clips);
    if (r.b - r.a < C.MIN_LEN) return Promise.resolve({ why: "empty" });
    if (clips.some(function (c) { return !C.isMidi(c) && C.clipEnd(c) > r.a && c.at < r.b && !buffers[c.s]; })) return Promise.resolve({ why: "missing" });
    var k = matchSlot(), added = false;
    if (k < 0) {
      if (rppLink()) return Promise.resolve({ why: "rpp" });                    // RPP-RT: a new effect would stay in Studio only
      if (!opts.add) return Promise.resolve({ why: "none" });
      if (proj.fx.length >= C.MAX_FX) return Promise.resolve({ why: "full" });
    }
    var before = snapshot(), pid = proj.id, job = { stop: false };
    ld.match = job;
    if (k < 0) {
      setMasterFx(proj.fx.concat([{ u: C.newId("fmatch", Math.random), id: "maximizer", on: true, s: {} }]));
      k = proj.fx.length - 1; added = true;
    }
    var s0 = proj.fx[k].s || {}, hadLearn = Object.prototype.hasOwnProperty.call(s0, "16"), learn = s0["16"];
    var g0 = typeof s0["1"] === "number" ? s0["1"] : 0, g = g0, n = 0, last = null;
    var cur = C.matchCeil(s0, goal.tp, goal.i);
    cur["16"] = 0;                                                                // Learn rests while Studio measures
    cur["1"] = g;
    setMasterFx(slotWith(k, cur));
    function back(why) {
      ld.match = null; ld.pre = "";
      if (proj && proj.id === pid) { restore(before); fixSelection(); changed(); FX.render(); }
      return { why: why };
    }
    function pass() {
      if (job.stop) return Promise.resolve(back("stopped"));
      if (!proj || proj.id !== pid) return Promise.resolve(back("changed"));
      n++;
      ld.pre = t("ld.matchPass", { n: n, m: C.MATCH_PASSES }) + " ";
      say(ld.pre + t("ld.mixing"));
      return ldMixRep(r).then(function (rep) {
        if (job.stop) return back("stopped");
        if (!proj || proj.id !== pid) return back("changed");
        last = rep;
        var st = C.matchStep(g, goal.i, rep.i);
        if (st.fail) return back("silent");
        if (st.done || n >= C.MATCH_PASSES) return finish(st.end);
        g = st.gain;
        cur = Object.assign({}, cur, { "1": g });
        setMasterFx(slotWith(k, cur));
        return pass();
      });
    }
    function finish(end) {
      ld.match = null; ld.pre = "";
      var fin = Object.assign({}, cur);
      if (hadLearn) fin["16"] = learn; else delete fin["16"];
      setMasterFx(slotWith(k, fin));
      commit(before);                                                            // one undo step for all of it
      FX.render();
      var tp = isFinite(last.tp) ? last.tp : last.sp;
      return { ok: true, i: last.i, tp: tp, g0: g0, g1: g, n: n, end: end, added: added, rep: last, to: goal, from: r.a };
    }
    return pass().then(null, function () { return back("error"); });
  }
  function ldMatchText(x) {
    if (x.end === "hi") return t("ld.matchHi", { i: numTxt(x.i, 1) });
    if (x.end === "lo") return t("ld.matchLo", { i: numTxt(x.i, 1) });
    var a = { n: x.n, i: numTxt(x.i, 1), tp: numTxt(x.tp, 1), g0: (x.g0 > 0 ? "+" : "") + numTxt(x.g0, 1), g1: (x.g1 > 0 ? "+" : "") + numTxt(x.g1, 1), to: numTxt(x.to.i, 1) };
    return t(Math.abs(x.i - x.to.i) <= C.MATCH_TOL + 0.05 ? (x.n === 1 ? "ld.matchDone1" : "ld.matchDone") : "ld.matchNear", a);
  }
  function ldMatchUi(on) {
    ldBusy(on);
    $("ld-match").disabled = on;
    $("ld-target").disabled = on;
    $("ld-mstop").hidden = !on;
  }
  function ldMatch(add) {
    var id = ldTarget(), goal = ldGoal(id);
    $("ld-addbox").hidden = true;
    if (!goal || ld.match) return;
    if (!add && matchSlot() < 0) {
      if (rppLink()) { $("ld-status").textContent = t("ld.matchRpp"); return; }
      if (proj && proj.fx.length >= C.MAX_FX) { $("ld-status").textContent = t("ld.matchFull"); return; }
      $("ld-addtext").textContent = t("ld.matchAdd", { c: numTxt(C.matchCeil({}, goal.tp)["2"], 1) });
      $("ld-addbox").hidden = false;
      return;
    }
    if (playing) pause();
    ldRefStop();
    ldMatchUi(true);
    var run = matchTarget(goal, { add: !!add, status: function (x) { $("ld-status").textContent = x; } });
    if (ld.match) ld.match.ui = true;
    run.then(function (x) {
      ldMatchUi(false);
      if (!x.ok) {
        $("ld-status").textContent = t(x.why === "stopped" ? "ld.matchStopped" : x.why === "missing" ? "toast.missing" : x.why === "empty" ? "ld.empty" : x.why === "full" ? "ld.matchFull" : x.why === "rpp" ? "ld.matchRpp" : "ld.matchFail");
        return;
      }
      if (proj) { ld.cur = x.rep; ld.curName = t("ld.colSong"); ld.curPid = proj.id; ld.curFrom = x.from; }
      ldReport();
      $("ld-status").textContent = ldMatchText(x);
    });
  }
  function ldCustomUi() {
    var on = ldTarget() === "custom", box = $("ld-custom");
    box.hidden = !on;
    var specs = !!SM.SPECS[ldTarget()];
    $("ld-matchrow").hidden = specs;                                             // ACX/Storytel: an RMS window, not a LUFS target
    if (!on) return;
    var lt = ldLt();
    if (document.activeElement !== $("ld-ci")) $("ld-ci").value = String(lt.i);
    if (document.activeElement !== $("ld-ctp")) $("ld-ctp").value = String(lt.tp);
  }
  function ldCustomSet() {
    if (!proj) return;
    var lt = C.normLt({ i: parseFloat($("ld-ci").value), tp: parseFloat($("ld-ctp").value) });
    if (!lt) return;
    if (JSON.stringify(lt) !== JSON.stringify(C.normLt(proj.lt))) setProject({ lt: lt });
    ldVerdict();
  }
  function ldDecodeFile(f, done) {
    if (!f) { done(null); return; }
    if (f.size > MAX_FILE) { showToast(t("toast.tooBig", { name: f.name })); done(null); return; }
    ldBusy(true);
    $("ld-status").textContent = t("ld.busy", { n: 0 });
    f.arrayBuffer().then(decode).then(function (buf) {
      var chans = [];
      for (var c = 0; c < Math.min(2, buf.numberOfChannels); c++) chans.push(buf.getChannelData(c));
      ldAnalyse(chans, buf.sampleRate, function (rep) { done(rep, buf); });
    }).then(null, function () { done(null); });
  }
  var LD_ACCEPT = "audio/*,.wav,.mp3,.ogg,.oga,.opus,.flac,.m4a,.m4b,.aac,.webm";
  function ldMeasureFile() {
    pickFilesP(LD_ACCEPT).then(function (files) {
      var f = files && files[0];
      if (!f) return;
      ldDecodeFile(f, function (rep) { ldFinish(rep, function (x) { ld.cur = x; ld.curPid = ""; ld.curName = t("ld.colFile", { name: String(f.name).slice(0, 60) }); }); });
    });
  }
  function ldPickRef() {
    pickFilesP(LD_ACCEPT).then(function (files) {
      var f = files && files[0];
      if (!f) return;
      ldDecodeFile(f, function (rep, buf) {
        ldRefStop();
        ldFinish(rep, function (x) {
          ld.ref = { rep: x, buf: buf, name: String(f.name).slice(0, 60), bands: bandsOf(buf) };
          refKeep(f, buf, x);                                                    // E7: kept with the song
        });
      });
    });
  }
  // the reference plays at the song's loudness, past the master (it is not part of the mix)
  function ldRefPlay() {
    if (ld.src) { ldRefStop(); return; }
    var a = audio(), ref = ld.ref, songI = ld.cur ? ld.cur.i : ld.live ? ld.live.i : -200;
    if (!a || !ref || !ref.buf) return;
    if (!ldOk(songI) || !ldOk(ref.rep.i)) { $("ld-status").textContent = t("ld.refNoMatch"); return; }
    if (playing) pause();
    resume();
    var gdb = clamp(songI - ref.rep.i, -40, 24), g = a.createGain(), s = a.createBufferSource();
    g.gain.value = C.dbToGain(gdb);
    s.buffer = ref.buf; s.connect(g); g.connect(a.destination);
    s.onended = function () { if (ld.src === s) ldRefStop(); };
    s.start();
    ld.src = s;
    var b = $("ld-refplay");
    b.setAttribute("aria-pressed", "true"); b.textContent = t("ld.refStop");
    $("ld-status").textContent = t("ld.refGain", { n: numTxt(Math.abs(gdb), 1), dir: t(gdb >= 0 ? "ld.louder" : "ld.quieter") });
  }
  function ldRefStop() {
    var s = ld.src;
    ld.src = null;
    if (s) { try { s.onended = null; s.stop(); } catch (e) {} try { s.disconnect(); } catch (e) {} }
    var b = $("ld-refplay");
    if (b) { b.setAttribute("aria-pressed", "false"); b.textContent = t("ld.refPlay"); }
  }
  function openLoudness() {
    if (!SM) { showToast(t("ld.fail")); return; }
    var sel = $("ld-target");
    if (!sel.options.length) LD_TARGETS.forEach(function (id) { var o = el("option", "", t("ld.t." + id)); o.value = id; sel.appendChild(o); });
    sel.value = ldTarget();
    if (ld.curPid && (!proj || proj.id !== ld.curPid)) { ld.cur = null; ld.curPid = ""; }   // another song is open now
    var bkOf = proj && proj.bk ? findBook(proj.bk) : null;
    if (bkOf) {                                   // a chapter: its book's spec, and the book check when it is still true
      sel.value = bkOf.spec;
      var fr = freshCheck(proj.id);
      if (fr && !ld.cur) { ld.cur = fr; ld.curPid = proj.id; ld.curName = proj.name || t("proj.untitled"); ld.curFrom = 0; }
    }
    $("ld-status").textContent = "";
    $("ld-addbox").hidden = true;
    showDlg("loud-dlg");
    ldCustomUi();
    ldShowLive();
    ldReport();
    ldNode();
    refToDialog();                                                               // E7
  }
  function closeLoudness() { ldRefStop(); if (ld.match && ld.match.ui) ld.match.stop = true; hideDlg("loud-dlg"); }

  // ---------- STUDIO-DAW E7: the reference track, in time with the song ----------
  // The project's ref (core.js normRef) is a file on the orOS disk, never a
  // track: it plays past the master and its meter, so no export, stem or
  // measurement ever has it. While the song plays it runs alongside, silent;
  // A/B (#ab-btn) silences the mix (abOut) and lets the reference be heard
  // at the song's loudness: the song's measurement, or the live meter's
  // integrated loudness while it plays, against the reference's own.
  var rf = { buf: null, path: "", loading: null, loadPath: "", on: false, src: null, g: null };
  function refOf() { return proj && proj.ref ? proj.ref : null; }
  function bandsOfChans(chans, rate) {
    if (!SM || !SM.Spectrum) return null;
    try { var sp = new SM.Spectrum(rate); sp.push(chans, chans[0].length, 0); return sp.read().bands; } catch (e) { return null; }
  }
  function bandsOf(buf) {
    var chans = [];
    for (var c = 0; c < Math.min(2, buf.numberOfChannels); c++) chans.push(buf.getChannelData(c));
    return bandsOfChans(chans, buf.sampleRate);
  }
  function refLoad() {
    var r = refOf();
    if (!r) return Promise.resolve(null);
    if (rf.buf && rf.path === r.path) return Promise.resolve(rf.buf);
    if (rf.loading && rf.loadPath === r.path) return rf.loading;
    var fs = fsApi();
    if (!fs) return Promise.resolve(null);
    rf.loadPath = r.path;
    rf.loading = Promise.resolve(fs.readBlob(r.path)).then(function (b) {
      if (!b) throw new Error("nofile");
      return b.arrayBuffer();
    }).then(decode).then(function (buf) {
      rf.loading = null;
      if (!refOf() || refOf().path !== r.path) return null;
      rf.buf = buf; rf.path = r.path;
      return buf;
    }, function () { rf.loading = null; showToast(t("rf.loadFail")); return null; });
    return rf.loading;
  }
  function refSongI() {
    if (ld.cur && proj && ld.curPid === proj.id && ldOk(ld.cur.i)) return ld.cur.i;
    return ld.live && ldOk(ld.live.i) ? ld.live.i : null;
  }
  function refGainNow() { var r = refOf(); return r ? C.refGainDb(refSongI(), r.i) : 0; }
  // the song's second that is scheduled at context time `when`
  function schedSec(when) {
    var p = playing;
    if (!p) return playhead;
    for (var i = p.passes.length - 1; i >= 0; i--) {
      var ps = p.passes[i];
      if (when >= ps.start) return ps.from + Math.min(when - ps.start, ps.to - ps.from);
    }
    return p.passes[0].from;
  }
  // the reference from the song's second `sec`, scheduled at `when` (heard,
  // like the mix, after the effects' delay); the one before stops there
  function refStart(when, sec) {
    var a = actx, r = refOf();
    refStopSrc(when);
    if (!a || !r) return;
    if (!rf.buf || rf.path !== r.path) {
      if (rf.on) refLoad().then(function (buf) { if (buf && playing && rf.on && !rf.src) refRestart(); });
      return;
    }
    var at = C.refAt(r, sec), wait = 0;
    if (at < 0) { wait = -at; at = 0; }
    if (at >= rf.buf.duration) return;
    if (!rf.g) { rf.g = a.createGain(); rf.g.connect(a.destination); }
    rf.g.gain.value = rf.on ? C.dbToGain(refGainNow()) : 0;
    var s = a.createBufferSource();
    s.buffer = rf.buf;
    s.connect(rf.g);
    s.start(Math.max(a.currentTime, when + fxLat + wait), at);
    rf.src = s;
  }
  function refRestart() { if (playing && actx) { var w = actx.currentTime + 0.03; refStart(w, schedSec(w)); } }
  function refStopSrc(when) {
    var s = rf.src;
    rf.src = null;
    if (!s) return;
    try { s.stop(when && actx ? Math.max(actx.currentTime, when + fxLat) : 0); } catch (e) {}
    if (!when) { try { s.disconnect(); } catch (e) {} }
  }
  function refMatch() {
    if (rf.on && rf.g && actx) rf.g.gain.setTargetAtTime(C.dbToGain(refGainNow()), actx.currentTime, 0.05);
  }
  function refSwitch(on) {
    var r = refOf(), a = audio();
    if (on && !r) return;
    rf.on = !!on;
    if (a && abOut) abOut.gain.setTargetAtTime(rf.on ? 0 : 1, a.currentTime, 0.01);
    if (a && rf.g) rf.g.gain.setTargetAtTime(rf.on ? C.dbToGain(refGainNow()) : 0, a.currentTime, 0.01);
    renderAb();
    if (!rf.on) { live(t("rf.mix")); return; }
    ldNode();
    refLoad().then(function (buf) { if (buf && playing && !rf.src) refRestart(); });
    var si = refSongI();
    live(si == null || r.i == null ? t("rf.noMatch") : t("rf.heard", { name: r.name, n: numTxt(refGainNow(), 1) }));
  }
  function renderAb() {
    var b = $("ab-btn");
    if (!b) return;
    var r = refOf();
    if (!r && rf.on) { rf.on = false; if (actx && abOut) abOut.gain.value = 1; }
    b.hidden = !r;
    b.setAttribute("aria-pressed", rf.on ? "true" : "false");
    b.classList.toggle("on", rf.on);
    setLabel(b, t("rf.abHint") + (r ? ": " + r.name : ""));
  }
  // the picked reference: its file onto the orOS disk, kept with the song
  function refKeep(f, buf, rep) {
    var fs = fsApi();
    if (!fs || !proj) { showToast(t("toast.noDisk")); return; }
    var name = String(f.name).replace(/\.[^.]+$/, "").slice(0, 80), path = C.sourcePath(C.newId("r", Math.random), name, C.extOf(f.name, f.type));
    var pid = proj.id, old = proj.ref ? proj.ref.path : "";
    Promise.resolve(fs.writeBlob(path, f)).then(function () {
      if (!proj || proj.id !== pid) return;
      rf.buf = buf; rf.path = path;
      if (ld.ref) ld.ref.path = path;
      setProject({ ref: { path: path, name: name, dur: buf.duration, i: ldOk(rep.i) ? rep.i : undefined, off: proj.ref ? proj.ref.off : 0 } });
      if (old && old !== path) refFileLater(old);
      renderAb();
      refPanel();
      live(t("rf.saved"));
    }, function () { showToast(t("toast.noDisk")); });
  }
  function refDrop() {
    var r = refOf();
    if (!r) return;
    refSwitch(false);
    refStopSrc(0);
    setProject({ ref: undefined });
    refFileLater(r.path);
    renderAb();
  }
  // a reference's file leaves the disk once no song keeps it (after the undo window)
  function refFileLater(path) {
    setTimeout(function () {
      if (data.projects.some(function (p) { return p.ref && p.ref.path === path; })) return;
      var fs = fsApi();
      if (fs && typeof fs.rm === "function") { try { Promise.resolve(fs.rm(path)).catch(function () {}); } catch (e) {} }
    }, 60000);
  }
  // the loudness dialog shows the song's kept reference
  function refToDialog() {
    var r = refOf();
    if (!r) { if (ld.ref && ld.ref.path) { ld.ref = null; ldReport(); } return; }
    if (ld.ref && ld.ref.path === r.path) { refPanel(); return; }
    refLoad().then(function (buf) {
      if (!buf || !refOf() || refOf().path !== r.path || !$("loud-dlg").open) return;
      ldBusy(true);
      ldAnalyse([buf.getChannelData(0)].concat(buf.numberOfChannels > 1 ? [buf.getChannelData(1)] : []), buf.sampleRate, function (rep) {
        ldFinish(rep, function (x) { ld.ref = { rep: x, buf: buf, name: r.name, path: r.path, bands: bandsOf(buf) }; });
      });
    });
  }
  // the offset field and the tonal balance of the song against the reference
  function refPanel() {
    var r = refOf(), box = $("ld-refbox");
    box.hidden = !r;
    if (r && document.activeElement !== $("ld-refoff")) $("ld-refoff").value = String(r.off || 0);
    var a = ld.cur && ld.cur.bands ? C.tonalBalance(ld.cur.bands) : [], b = ld.ref && ld.ref.bands ? C.tonalBalance(ld.ref.bands) : [];
    var cv = $("ld-tb"), show = a.length > 2 && b.length > 2;
    $("ld-tbsec").hidden = !show;
    if (!show) return;
    var g = cv.getContext && cv.getContext("2d");
    var w = cv.width = Math.max(240, Math.round(cv.clientWidth || 320)), h = cv.height = 120, css = getComputedStyle(document.documentElement);
    var x = function (hz) { return (Math.log(hz / 40) / Math.log(16000 / 40)) * (w - 8) + 4; }, y = function (db) { return h / 2 - clamp(db, -15, 15) / 15 * (h / 2 - 6); };
    if (g) {
      g.clearRect(0, 0, w, h);
      g.strokeStyle = css.getPropertyValue("--border").trim() || "#444"; g.lineWidth = 1;
      [100, 1000, 10000].forEach(function (hz) { g.beginPath(); g.moveTo(x(hz), 0); g.lineTo(x(hz), h); g.stroke(); });
      g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
      [[b, css.getPropertyValue("--text-dim").trim() || "#999", 2], [a, css.getPropertyValue("--accent").trim() || "#6d4aff", 2.5]].forEach(function (L) {
        g.strokeStyle = L[1]; g.lineWidth = L[2]; g.beginPath();
        L[0].forEach(function (q, k) { if (k) g.lineTo(x(q[0]), y(q[1])); else g.moveTo(x(q[0]), y(q[1])); });
        g.stroke();
      });
    }
    var part = function (lo, hi) {
      var bb = {}, s = 0, n = 0;
      b.forEach(function (q) { bb[q[0]] = q[1]; });
      a.forEach(function (q) { if (q[0] >= lo && q[0] < hi && q[0] in bb) { s += q[1] - bb[q[0]]; n++; } });
      return n ? numTxt(s / n, 1) : "–";
    };
    var line = t("rf.tbLine", { lo: part(40, 250), mid: part(250, 4000), hi: part(4000, 16001) });
    $("ld-tbline").textContent = line;
    cv.setAttribute("aria-label", line);
  }

  // ---------- 9b. Separate vocals and instruments (stems.js, wave S2) ----------
  // Demucs on this device splits the source of the selected clip into
  // vocals, drums, bass and the rest (or vocals and the instrumental).
  // Each part becomes a 24-bit FLAC on the disk (it syncs like any
  // Studio sound), a source with st: { of, k } and a clip on a new
  // track at the very place of the selected clip; the clip's own track
  // is muted, never deleted, and the whole step is one Undo. A stopped
  // separation goes on where it stopped (stems.js keeps the finished
  // stretches). stems.js and flac.js load only when asked.
  var stm = { parts: 0, src: "", clip: "", ctrl: null };
  var STEM_ORDER = { 4: ["vocals", "drums", "bass", "other"], 2: ["vocals", "inst"] };
  var stemsP = null;
  function stemsLoad() {
    if (window.StudioStems && window.StudioStems.separate) return Promise.resolve(window.StudioStems);
    if (!stemsP) {
      stemsP = new Promise(function (ok, fail) {
        var s = document.createElement("script");
        s.src = "stems.js?v=" + VER;
        s.onload = function () { if (window.StudioStems && window.StudioStems.separate) ok(window.StudioStems); else fail(new Error("stems")); };
        s.onerror = function () { fail(new Error("stems.js")); };
        document.head.appendChild(s);
      });
      stemsP.catch(function () { stemsP = null; });
    }
    return stemsP;
  }
  function stemsFree(parts) { return C.MAX_TRACKS - tracks().length >= parts; }
  function stemsMinutes(sec, SS) {
    // one worker does about 3.2 minutes of work per minute of music
    // (measured in Chromium, WebAssembly, one thread); phones are slower
    var per = 190 * (SS.phone() ? 3 : 1) / SS.workerCount();
    return Math.max(1, Math.round(sec / 60 * per / 60));
  }
  function openStems() {
    var c = selClip ? C.find(data, "clips", selClip) : null, src = c && !C.isMidi(c) ? sourceOf(c.s) : null;
    if (!src) return;
    if (!fsApi()) { showToast(t("toast.noDisk")); return; }
    stm.src = src.id; stm.clip = c.id;
    stm.parts = prefs.stemParts === 2 ? 2 : 4;
    $("stems-src").textContent = t("stm.of", { name: src.name.replace(/\.[a-z0-9]{1,5}$/i, ""), t: C.fmtTime(src.dur).replace(/\.\d+$/, "") });
    $("stems-opts").hidden = false; $("stems-run").hidden = true;
    $("stems-go").disabled = true;
    $("stems-status").textContent = "";
    showDlg("stems-dlg");
    stemsLoad().then(function (SS) { renderStems(SS); }, function () { $("stems-info").textContent = t("stm.err.engine"); });
  }
  function renderStems(SS) {
    var src = sourceOf(stm.src);
    if (!src || !$("stems-dlg").open) return;
    radioChips($("stems-parts"), [4, 2], stm.parts, function (v) { return t("stm.parts" + v); }, function (v) {
      stm.parts = v; prefs.stemParts = v; savePrefs(); renderStems(SS);
    });
    var lines = [], warn = [];
    var long = src.dur > SS.MAX_SEC;
    if (long) warn.push(t("stm.long", { n: Math.round(SS.MAX_SEC / 60) }));
    if (!stemsFree(stm.parts)) warn.push(t("stm.tracks", { n: stm.parts, max: C.MAX_TRACKS }));
    if (SS.phone()) warn.push(t("stm.phone"));
    $("stems-go").disabled = long || !stemsFree(stm.parts) || !SS.MODEL.sha;
    if (!SS.MODEL.sha) warn.push(t("stm.err.unavailable"));
    Promise.all([SS.ready(), SS.pending(stm.src, src.dur)]).then(function (r) {
      if (!$("stems-dlg").open || stm.ctrl) return;
      if (!r[0]) lines.push(t("stm.download", { mb: SS.APPROX_MB }));
      lines.push(t("stm.time", { n: stemsMinutes(src.dur, SS) }));
      if (r[1]) lines.push(t("stm.resume", { n: Math.round(r[1] * 100) }));
      $("stems-info").textContent = lines.join(" ");
      $("stems-warn").textContent = warn.join(" ");
      $("stems-warn").hidden = !warn.length;
      $("stems-forget").hidden = !r[0];
    });
  }
  function stemsBusy(on) {
    $("stems-opts").hidden = on; $("stems-run").hidden = !on;
    $("stems-go").hidden = on; $("stems-forget").hidden = true;
  }
  // the source's sound at 44.1 kHz, stereo
  function stemsInput(buf) {
    var rate = 44100, n = Math.max(1, Math.round(buf.duration * rate));
    var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    var oc = new OAC(2, n, rate), node = oc.createBufferSource();
    node.buffer = buf; node.connect(oc.destination); node.start(0);
    return oc.startRendering().then(function (r) {
      var l = r.getChannelData(0), rr = buf.numberOfChannels > 1 ? r.getChannelData(1) : l;
      return [l, rr];
    });
  }
  function startStems() {
    var src = sourceOf(stm.src), clip = C.find(data, "clips", stm.clip);
    if (!src || !clip || stm.ctrl) return;
    var parts = stm.parts, order = STEM_ORDER[parts];
    if (!stemsFree(parts)) return;
    var ctrl = stm.ctrl = new AbortController(), SS = window.StudioStems, pid = proj.id;
    stemsBusy(true);
    var status = function (txt, f) { $("stems-status").textContent = txt; if (f != null) $("stems-bar").value = f; };
    status(t("stm.prep"), 0);
    var bufP = state[src.id] === "ok" && buffers[src.id] ? Promise.resolve(buffers[src.id]) : loadSource(src).then(function () {
      if (!buffers[src.id]) throw Object.assign(new Error("missing"), { code: "missing" });
      return buffers[src.id];
    });
    bufP.then(stemsInput).then(function (lr) {
      return SS.separate(lr[0], lr[1], {
        job: src.id, signal: ctrl.signal,
        onDownload: function (f) { status(t("stm.dl", { n: Math.round(f * 100) }), f); },
        onProgress: function (f, rest) {
          status(rest == null ? t("stm.working", { n: Math.round(f * 100) }) : t("stm.left", { n: Math.round(f * 100), t: C.fmtTime(rest).replace(/\.\d+$/, "") }), f);
        }
      });
    }).then(function (out) {
      if (parts === 2) out.inst = SS.inst([out.drums, out.bass, out.other]);
      return flacLoad().then(function (FL) {
        var made = [];
        return order.reduce(function (p, k, i) {
          return p.then(function () {
            if (ctrl.signal.aborted) throw Object.assign(new Error("cancelled"), { code: "cancelled" });
            status(t("stm.save", { name: t("stm.k." + k) }), i / order.length);
            return flacBlob(FL, out[k], 44100).then(function (blob) {
              return blob.arrayBuffer().then(decode).then(function (buf) { made.push({ k: k, blob: blob, buf: buf }); });
            });
          });
        }, Promise.resolve()).then(function () { return made; });
      });
    }).then(function (made) {
      if (!proj || proj.id !== pid) throw Object.assign(new Error("moved"), { code: "moved" });
      var base = src.name.replace(/\.[a-z0-9]{1,5}$/i, "");
      var before = snapshot(), fs = fsApi(), lic = src.lic;
      return made.reduce(function (p, m) {
        return p.then(function () {
          var name = C.clipLine(base + " - " + t("stm.k." + m.k), 76) + ".flac";
          var id = C.newId("s", Math.random), path = C.sourcePath(id, name, "flac");
          return Promise.resolve(fs.writeBlob(path, m.blob)).then(function () {
            put("sources", C.normSource({ id: id, m: 0, p: pid, name: name, path: path, dur: m.buf.duration, ch: 2, lic: lic, st: { of: src.id, k: m.k } }));
            keepBuffer(id, m.buf);
            var tr = addTrack(C.clipLine(t("stm.k." + m.k), C.MAX_NAME));
            if (!tr) return;
            put("clips", C.normClip({ id: C.newId("c", Math.random), m: 0, p: pid, t: tr.id, s: id, at: clip.at, off: clip.off, len: clip.len, gain: clip.gain, fi: clip.fi, fo: clip.fo }));
          });
        });
      }, Promise.resolve()).then(function () {
        var own = C.find(data, "tracks", clip.t);
        if (own && !own.mute) put("tracks", Object.assign({}, own, { mute: true }));
        undoStack.push(before); redoStack = [];
        changed();
        stm.ctrl = null;
        hideDlg("stems-dlg");
        showToast(t("stm.done", { n: made.length }));
      });
    }).catch(function (e) {
      stm.ctrl = null;
      var code = e && e.code, known = ["cancelled", "download", "hash", "quota", "long", "memory", "unavailable", "missing", "moved"];
      if (code === "cancelled") { hideDlg("stems-dlg"); showToast(t("stm.stopped")); return; }
      stemsBusy(false);
      $("stems-warn").textContent = t("stm.err." + (known.indexOf(code) >= 0 ? code : "engine"));
      $("stems-warn").hidden = false;
      $("stems-go").disabled = false;
    });
  }
  function forgetStems() {
    stemsLoad().then(function (SS) { return SS.forget(); }).then(function () {
      showToast(t("stm.forgotten"));
      if (window.StudioStems) renderStems(window.StudioStems);
    });
  }

  // ---------- 9b2. Clean the voice (../voiceclean.js, wave K2) ----------
  // DeepFilterNet3 on this device takes background noise out of speech.
  // The cleaned sound is a 24-bit FLAC on the disk, a source with
  // st: { of, k: "voice" }, and every clip of this project that played
  // the original plays the cleaned one; the original stays on the disk
  // and the whole step is one Undo. "Every voice of this project" (on by
  // default in a book chapter) cleans all its recorded sounds at once.
  var vc = { src: "", clip: "", level: "medium", all: false, ctrl: null, prev: {}, audio: null };
  var lazyP = {};
  function lazyScript(src, name) {
    if (window[name]) return Promise.resolve(window[name]);
    if (!lazyP[src]) {
      lazyP[src] = new Promise(function (ok, fail) {
        var s = document.createElement("script");
        s.src = src + "?v=" + VER;
        s.onload = function () { if (window[name]) ok(window[name]); else fail(new Error(name)); };
        s.onerror = function () { fail(new Error(src)); };
        document.head.appendChild(s);
      });
      lazyP[src].catch(function () { delete lazyP[src]; });
    }
    return lazyP[src];
  }
  function vcLoad() { return lazyScript("../voiceclean.js", "OrosVoiceClean"); }
  function fmtDur(sec) { return sec < 60 ? t("vc.sec", { n: Math.max(5, Math.ceil(sec / 5) * 5) }) : t("vc.min", { n: Math.round(sec / 60) }); }
  // the recorded sounds of this project a "clean every voice" takes
  function vcVoices() {
    var seen = {}, out = [];
    projClips().forEach(function (c) {
      if (C.isMidi(c) || seen[c.s]) return;
      seen[c.s] = true;
      var s = sourceOf(c.s);
      if (s && !(s.st && s.st.k === "voice")) out.push(s);
    });
    return out;
  }
  function vcTargets() {
    var src = sourceOf(vc.src);
    if (!src) return [];
    if (!vc.all) return [src];
    var list = vcVoices();
    if (!list.some(function (s) { return s.id === src.id; })) list.unshift(src);
    return list;
  }
  function openVoice() {
    var c = selClip ? C.find(data, "clips", selClip) : null, src = c && !C.isMidi(c) ? sourceOf(c.s) : null;
    if (!src) return;
    if (!fsApi()) { showToast(t("toast.noDisk")); return; }
    vc.src = src.id; vc.clip = c.id; vc.prev = {};
    vc.level = ["gentle", "medium", "full"].indexOf(prefs.vcLevel) >= 0 ? prefs.vcLevel : "medium";
    vc.all = !!(proj && proj.bk) && vcVoices().length > 1;
    $("vc-src").textContent = t("stm.of", { name: src.name.replace(/\.[a-z0-9]{1,5}$/i, ""), t: C.fmtTime(src.dur).replace(/\.\d+$/, "") });
    $("vc-opts").hidden = false; $("vc-run").hidden = true; $("vc-go").hidden = false;
    $("vc-go").disabled = true; $("vc-warn").hidden = true;
    showDlg("vc-dlg");
    vcLoad().then(renderVoice, function () { $("vc-info").textContent = t("vc.err.engine"); });
  }
  function renderVoice(V) {
    var src = sourceOf(vc.src);
    if (!src || !$("vc-dlg").open) return;
    radioChips($("vc-level"), ["gentle", "medium", "full"], vc.level, function (v) { return t("vc.k." + v); }, function (v) {
      vc.level = v; prefs.vcLevel = v; savePrefs(); renderVoice(V);
    });
    var n = vcVoices().length;
    $("vc-all-row").hidden = n < 2;
    $("vc-all-lbl").textContent = t("vc.all", { n: n });
    $("vc-all").checked = vc.all;
    var list = vcTargets(), sec = 0, warn = [];
    list.forEach(function (s) { sec += s.dur || 0; });
    if (list.some(function (s) { return s.dur > V.MAX_SEC; })) warn.push(t("vc.err.long"));
    if (!V.WASM.sha) warn.push(t("vc.err.unavailable"));
    $("vc-go").disabled = !!warn.length;
    $("vc-before").disabled = $("vc-after").disabled = !V.WASM.sha;
    V.ready().then(function (have) {
      if (!$("vc-dlg").open || vc.ctrl) return;
      var lines = [];
      if (!have) lines.push(t("vc.download", { mb: V.APPROX_MB }));
      var need = V.seconds(sec, 1);
      lines.push(need < 60 ? t("vc.timeLt") : t("vc.time", { t: fmtDur(need) }));
      $("vc-info").textContent = lines.join(" ");
      $("vc-warn").textContent = warn.join(" ");
      $("vc-warn").hidden = !warn.length;
      $("vc-forget").hidden = !have;
    });
  }
  function vcBusy(on) {
    $("vc-opts").hidden = on; $("vc-run").hidden = !on;
    $("vc-go").hidden = on; $("vc-forget").hidden = true;
  }
  function vcBuffer(src) {
    if (state[src.id] === "ok" && buffers[src.id]) return Promise.resolve(buffers[src.id]);
    return loadSource(src).then(function () {
      if (!buffers[src.id]) throw Object.assign(new Error("missing"), { code: "missing" });
      return buffers[src.id];
    });
  }
  // 10 seconds of the selected clip at 48 kHz
  function vcSnippet(V) {
    var src = sourceOf(vc.src), clip = C.find(data, "clips", vc.clip);
    return vcBuffer(src).then(function (buf) {
      var off = clip ? Math.min(clip.off, Math.max(0, buf.duration - 10)) : 0, len = Math.min(10, buf.duration - off);
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      var oc = new OAC(1, Math.max(1, Math.round(len * V.RATE)), V.RATE), node = oc.createBufferSource();
      node.buffer = buf; node.connect(oc.destination); node.start(0, off, len);
      return oc.startRendering().then(function (r) { return [r.getChannelData(0)]; });
    });
  }
  function vcPlay(blob) {
    if (vc.audio) { vc.audio.pause(); URL.revokeObjectURL(vc.audio.src); }
    vc.audio = new Audio(URL.createObjectURL(blob));
    vc.audio.play().catch(function () {});
  }
  function vcPreview(after) {
    var V = window.OrosVoiceClean;
    if (!V || vc.ctrl) return;
    var key = after ? vc.level : "before";
    if (vc.prev[key]) { vcPlay(vc.prev[key]); return; }
    $("vc-info").textContent = after ? t("vc.previewing") : "";
    var ctrl = new AbortController();
    vcSnippet(V).then(function (pl) {
      if (!after) return pl;
      return V.clean(pl, { strength: vc.level, signal: ctrl.signal, onDownload: function (f) { $("vc-info").textContent = t("vc.dl", { n: Math.round(f * 100) }); } });
    }).then(function (pl) {
      vc.prev[key] = V.wav(pl, V.RATE);
      if ($("vc-dlg").open) { vcPlay(vc.prev[key]); renderVoice(V); }
    }, function (e) {
      $("vc-warn").textContent = t("vc.err." + vcCode(e)); $("vc-warn").hidden = false;
    });
  }
  function vcCode(e) {
    var code = e && e.code, known = ["cancelled", "download", "hash", "quota", "long", "memory", "unavailable", "missing", "moved", "empty"];
    return known.indexOf(code) >= 0 ? code : "engine";
  }
  function startVoice() {
    var list = vcTargets();
    if (!list.length || vc.ctrl) return;
    if (vc.audio) vc.audio.pause();
    var V = window.OrosVoiceClean, ctrl = vc.ctrl = new AbortController(), pid = proj.id, level = vc.level, count = list.length;
    vcBusy(true);
    var status = function (txt, f) { $("vc-status").textContent = txt; if (f != null) $("vc-bar").value = f; };
    status(t("vc.prep"), 0);
    var made = [];
    list.reduce(function (p, src, i) {
      return p.then(function () {
        var part = function (f) { return (i + f) / count; };
        var name = src.name.replace(/\.[a-z0-9]{1,5}$/i, "");
        status(t("vc.prep"), part(0));
        return vcBuffer(src).then(V.at48k).then(function (planes) {
          return V.clean(planes, {
            strength: level, signal: ctrl.signal,
            onDownload: function (f) { status(t("vc.dl", { n: Math.round(f * 100) }), part(0)); },
            onProgress: function (f, rest) {
              var pct = Math.round(part(f) * 100);
              status(rest == null ? t("vc.working", { n: pct }) : t("vc.left", { n: pct, t: fmtDur(rest) }), part(f));
            }
          });
        }).then(function (out) {
          if (ctrl.signal.aborted) throw Object.assign(new Error("cancelled"), { code: "cancelled" });
          status(t("vc.save", { name: name }), part(1));
          return flacLoad().then(function (FL) { return flacBlob(FL, out, V.RATE); });
        }).then(function (blob) {
          return blob.arrayBuffer().then(decode).then(function (buf) { made.push({ src: src, blob: blob, buf: buf }); });
        });
      });
    }, Promise.resolve()).then(function () {
      if (!proj || proj.id !== pid) throw Object.assign(new Error("moved"), { code: "moved" });
      var before = snapshot(), fs = fsApi();
      return made.reduce(function (p, m) {
        return p.then(function () {
          var base = m.src.name.replace(/\.[a-z0-9]{1,5}$/i, "");
          var name = C.clipLine(t("vc.name", { name: base }), 76) + ".flac";
          var id = C.newId("s", Math.random), path = C.sourcePath(id, name, "flac");
          return Promise.resolve(fs.writeBlob(path, m.blob)).then(function () {
            put("sources", C.normSource({ id: id, m: 0, p: pid, name: name, path: path, dur: m.buf.duration, ch: m.buf.numberOfChannels,
                                           lic: m.src.lic, st: { of: m.src.id, k: "voice" } }));
            keepBuffer(id, m.buf);
            allClips().forEach(function (c) { if (c.s === m.src.id) put("clips", Object.assign({}, c, { s: id })); });
          });
        });
      }, Promise.resolve()).then(function () {
        undoStack.push(before); redoStack = [];
        changed();
        vc.ctrl = null;
        hideDlg("vc-dlg");
        showToast(t("vc.done", { n: made.length }));
      });
    }).catch(function (e) {
      vc.ctrl = null;
      var code = vcCode(e);
      if (code === "cancelled") { hideDlg("vc-dlg"); showToast(t("vc.stopped")); return; }
      vcBusy(false);
      $("vc-warn").textContent = t("vc.err." + code);
      $("vc-warn").hidden = false;
      $("vc-go").disabled = false;
    });
  }
  function forgetVoice() {
    vcLoad().then(function (V) { return V.forget(); }).then(function () {
      showToast(t("vc.forgotten"));
      if (window.OrosVoiceClean) renderVoice(window.OrosVoiceClean);
    });
  }

  // ---------- 9b3. Sound to MIDI (tomidi.js, wave K4) ----------
  // Basic Pitch on this device writes the notes it hears in the selected
  // clip (or in a recording made right here: hum, whistle, sing) as a MIDI
  // clip on a new instrument track, at the clip's place (or the
  // playhead). One Undo; Export MIDI on the new clip saves a .mid file.
  var tm = { mode: "clip", clip: "", kind: "melody", sens: 3, quant: 0, inst: "piano", ctrl: null, rec: null, blob: null, recT: 0 };
  var TM_INSTS = ["piano", "epiano", "organ", "strings", "lead", "bass"];
  function tmLoad() { return lazyScript("tomidi.js", "StudioToMidi"); }
  function openToMidi(mode) {
    if (!ensureProject()) return;
    tm.mode = mode; tm.blob = null;
    var c = selClip ? C.find(data, "clips", selClip) : null, src = c && !C.isMidi(c) ? sourceOf(c.s) : null;
    if (mode === "clip" && !src) return;
    tm.clip = c ? c.id : "";
    tm.kind = prefs.tmKind === "poly" ? "poly" : (mode === "hum" ? "melody" : prefs.tmKind === "melody" ? "melody" : "poly");
    tm.sens = [2, 3, 4].indexOf(prefs.tmSens) >= 0 ? prefs.tmSens : 3;
    tm.quant = [0, 8, 16].indexOf(prefs.tmQuant) >= 0 ? prefs.tmQuant : 0;
    tm.inst = TM_INSTS.indexOf(prefs.tmInst) >= 0 ? prefs.tmInst : "piano";
    $("tm-src").textContent = mode === "hum" ? t("tm.humHint") : t("stm.of", { name: src.name.replace(/\.[a-z0-9]{1,5}$/i, ""), t: C.fmtTime(c.len).replace(/\.\d+$/, "") });
    $("tm-rec-row").hidden = mode !== "hum";
    $("tm-rec").textContent = t("tm.rec"); $("tm-rec-time").textContent = "";
    $("tm-opts").hidden = false; $("tm-run").hidden = true; $("tm-go").hidden = false; $("tm-warn").hidden = true;
    var sel = $("tm-inst");
    sel.textContent = "";
    TM_INSTS.forEach(function (id) { var o = document.createElement("option"); o.value = id; o.textContent = t("snd." + id); sel.appendChild(o); });
    sel.value = tm.inst;
    showDlg("tm-dlg");
    tmLoad().then(renderToMidi, function () { $("tm-info").textContent = t("vc.err.engine"); });
  }
  function renderToMidi(TM) {
    if (!$("tm-dlg").open) return;
    radioChips($("tm-kind"), ["melody", "poly"], tm.kind, function (v) { return t("tm.k." + v); }, function (v) { tm.kind = v; prefs.tmKind = v; savePrefs(); renderToMidi(TM); });
    radioChips($("tm-sens"), [2, 3, 4], tm.sens, function (v) { return t("tm.s" + v); }, function (v) { tm.sens = v; prefs.tmSens = v; savePrefs(); renderToMidi(TM); });
    radioChips($("tm-quant"), [0, 8, 16], tm.quant, function (v) { return t("tm.q" + v); }, function (v) { tm.quant = v; prefs.tmQuant = v; savePrefs(); renderToMidi(TM); });
    var free = C.MAX_TRACKS - tracks().length > 0, warn = [];
    if (!free) warn.push(t("tm.tracks", { max: C.MAX_TRACKS }));
    var c = C.find(data, "clips", tm.clip);
    if (tm.mode === "clip" && c && c.len > TM.MAX_SEC) warn.push(t("tm.long", { n: Math.round(TM.MAX_SEC / 60) }));
    $("tm-go").disabled = !!warn.length || (tm.mode === "hum" && !tm.blob) || !!tm.rec;
    $("tm-warn").textContent = warn.join(" "); $("tm-warn").hidden = !warn.length;
    TM.ready().then(function (have) { if ($("tm-dlg").open) $("tm-info").textContent = have ? "" : t("tm.download"); });
  }
  // records through the Studio recorder worklet, like any take; mono
  function tmRecord() {
    if (tm.rec) { tm.rec.stop(); return; }
    var a = audio();
    if (!a || !navigator.mediaDevices || !window.AudioWorkletNode) { showToast(t("tm.err.mic")); return; }
    var stream = null;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } }).then(function (st) {
      stream = st;
      recWorklet = recWorklet || a.audioWorklet.addModule("rec.worklet.js");
      return recWorklet;
    }).then(function () {
      var srcNode = a.createMediaStreamSource(stream);
      var node = new AudioWorkletNode(a, "studio-recorder", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      var mute = a.createGain(); mute.gain.value = 0;
      srcNode.connect(node); node.connect(mute); mute.connect(a.destination);
      var chunks = [], frames = 0, tick = null, stopped = false;
      function end() {
        if (stopped) return;
        stopped = true;
        clearInterval(tick);
        try { srcNode.disconnect(); node.disconnect(); mute.disconnect(); } catch (e) {}
        stream.getTracks().forEach(function (x) { x.stop(); });
        tm.rec = null;
        if (frames) {
          var buf = a.createBuffer(1, frames, a.sampleRate), d = buf.getChannelData(0), at = 0;
          chunks.forEach(function (c) { d.set(c[0], at); at += c[0].length; });
          tm.blob = buf;
        }
        $("tm-rec").textContent = t("tm.again");
        if (window.StudioToMidi) renderToMidi(window.StudioToMidi);
      }
      node.port.onmessage = function (e) {
        var m = e.data || {};
        if (m.chunk) { chunks.push(m.chunk); frames += m.chunk[0].length; }
        if (m.done) end();
      };
      tm.rec = { stop: function () { node.port.postMessage("stop"); setTimeout(end, 500); } };
      tm.recT = Date.now();
      $("tm-rec").textContent = t("tm.stop");
      tick = setInterval(function () {
        var sec = (Date.now() - tm.recT) / 1000;
        $("tm-rec-time").textContent = C.fmtTime(sec).replace(/\.\d+$/, "");
        if (sec >= 60 && tm.rec) tm.rec.stop();
      }, 250);
      if (window.StudioToMidi) renderToMidi(window.StudioToMidi);
    }).catch(function () {
      if (stream) stream.getTracks().forEach(function (x) { x.stop(); });
      showToast(t("tm.err.mic"));
    });
  }
  function tmInput(TM) {
    if (tm.mode === "hum") {
      if (!tm.blob) return Promise.reject(Object.assign(new Error("empty"), { code: "empty" }));
      var at = playhead;
      return TM.at22k(tm.blob).then(function (x) { return { x: x, at: at, name: t("tm.humName") }; });
    }
    var c = C.find(data, "clips", tm.clip), src = c && sourceOf(c.s);
    if (!src) return Promise.reject(Object.assign(new Error("missing"), { code: "missing" }));
    return vcBuffer(src).then(function (buf) {
      var off = Math.min(c.off, buf.duration), len = Math.max(0.05, Math.min(c.len, buf.duration - off));
      var OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
      var oc = new OAC(1, Math.max(1, Math.round(len * TM.SR)), TM.SR), node = oc.createBufferSource();
      node.buffer = buf; node.connect(oc.destination); node.start(0, off, len);
      return oc.startRendering().then(function (r) { return { x: r.getChannelData(0), at: c.at, name: src.name.replace(/\.[a-z0-9]{1,5}$/i, "") }; });
    });
  }
  function startToMidi() {
    var TM = window.StudioToMidi;
    if (!TM || tm.ctrl || tm.rec) return;
    tm.inst = $("tm-inst").value; prefs.tmInst = tm.inst; savePrefs();
    var ctrl = tm.ctrl = new AbortController(), pid = proj.id;
    $("tm-opts").hidden = true; $("tm-run").hidden = false; $("tm-go").hidden = true;
    var status = function (txt, f) { $("tm-status").textContent = txt; if (f != null) $("tm-bar").value = f; };
    status(t("vc.prep"), 0);
    var input;
    tmInput(TM).then(function (r) {
      input = r;
      return TM.convert(r.x, { kind: tm.kind, sens: tm.sens, quant: tm.quant, bpm: proj.bpm, signal: ctrl.signal,
                               onProgress: function (f) { status(t("tm.working", { n: Math.round(f * 100) }), f); } });
    }).then(function (notes) {
      if (!proj || proj.id !== pid) throw Object.assign(new Error("moved"), { code: "moved" });
      var cut = notes.length > C.MAX_NOTES;
      notes = C.normNotes(notes.slice(0, C.MAX_NOTES));
      var before = snapshot();
      var tr = addTrack(C.clipLine(t("tm.track", { name: input.name }), C.MAX_NAME), tm.inst);
      if (!tr) throw Object.assign(new Error("tracks"), { code: "tracks" });
      var end = notes.reduce(function (m, n) { return Math.max(m, n[1] + n[2]); }, 0);
      put("clips", C.normClip({ id: C.newId("c", Math.random), m: 0, p: pid, t: tr.id, at: input.at, off: 0,
                                len: Math.max(C.MIN_LEN, barCeil(input.at + end) - input.at), name: input.name, n: notes }));
      undoStack.push(before); redoStack = [];
      changed();
      tm.ctrl = null;
      hideDlg("tm-dlg");
      showToast(t(cut ? "tm.doneCut" : "tm.done", { n: notes.length, max: C.MAX_NOTES }));
    }).catch(function (e) {
      tm.ctrl = null;
      var code = e && e.code === "tracks" ? "tracks" : vcCode(e);
      if (code === "cancelled") { hideDlg("tm-dlg"); return; }
      $("tm-opts").hidden = false; $("tm-run").hidden = true; $("tm-go").hidden = false;
      $("tm-warn").textContent = code === "empty" ? t("tm.err.empty") : code === "tracks" ? t("tm.tracks", { max: C.MAX_TRACKS }) : t("vc.err." + code);
      $("tm-warn").hidden = false;
    });
  }

  // ---------- 9b2. Stems and MIDI for Claude (G-S4, inbox chat-20261207-7) ----------
  // Gate's studio_stems / studio_to_midi (edit_in_app stems / tomidi): an
  // audio file of the disk → files, made here with the same engines as
  // the buttons. Chris 2026-12-07: the job shows on the owner's screen
  // with its progress and Stop (card «Ναι, με πρόοδο και Stop»), and the
  // first stems job downloads the model itself («Ναι, μέσα στη δουλειά»).
  // The open song never changes. → Promise<[{ name, blob }]>, or a
  // rejection with a code: nofile, cloud, notaudio, toolong, busy,
  // cancelled, download, hash, quota, memory, empty, engine.
  var aj = { ctrl: null };
  function ajErr(code) { return Object.assign(new Error(code), { code: code }); }
  function ajBlob(path) {
    var fs = fsApi(), cloud = false;
    if (!fs) return Promise.reject(ajErr("nofile"));
    return Promise.resolve().then(function () { return fs.readBlob(path); }).catch(function () { return null; }).then(function (b) {
      var V = vaultApi();
      if (b || !V || typeof V.cloudBlob !== "function") return b;     // G-S1: a file in the cloud only
      return Promise.resolve(V.cloudBlob(path)).catch(function () { cloud = true; return null; });
    }).then(function (b) {
      if (!b) throw ajErr(cloud ? "cloud" : "nofile");
      return b;
    });
  }
  // the resume key of a separation (stems.js keeps finished stretches by it)
  function ajKey(path) {
    var h = 0x811c9dc5;
    for (var i = 0; i < path.length; i++) { h ^= path.charCodeAt(i); h = Math.imul(h, 16777619); }
    return "g" + (h >>> 0).toString(16);
  }
  function ajStatus(txt, f) { $("aj-status").textContent = txt; if (f != null) $("aj-bar").value = f; }
  function aiFile(op, st) {
    if (aj.ctrl || stm.ctrl || tm.ctrl || recording) return Promise.reject(ajErr("busy"));
    var ctrl = aj.ctrl = new AbortController(), sig = ctrl.signal;
    var base = String(st.from).replace(/^.*\//, "").replace(/\.[a-z0-9]{1,5}$/i, "") || "audio";
    $("aj-title").textContent = t(op === "stems" ? "aj.stems" : "aj.midi");
    $("aj-file").textContent = String(st.from).replace(/^.*\//, "");
    ajStatus(t("stm.prep"), 0);
    showDlg("aj-dlg");
    var cut = function (p) { return p.then(function (v) { if (sig.aborted) throw ajErr("cancelled"); return v; }); };
    var G = null;
    try { G = window.parent && window.parent !== window ? window.parent.orosGate : null; } catch (e) { G = null; }
    var okP = G && typeof G.readOk === "function" ? Promise.resolve(G.readOk(st.from)) : Promise.resolve("gateOff");
    var job = cut(okP.then(function (why) {
      if (why) throw ajErr(why === "outside" ? "outside" : "notAllowed");    // only a file of Claude's folders
      return ajBlob(st.from);
    })).then(function (b) {
      return b.arrayBuffer().then(decode).catch(function () { throw ajErr("notaudio"); });
    }).then(function (buf) {
      if (buf.duration > 15 * 60) throw ajErr("toolong");
      if (op === "stems") {
        var parts = st.pieces === 2 ? 2 : 4, order = STEM_ORDER[parts], SS;
        return cut(stemsLoad()).then(function (x) { SS = x; return stemsInput(buf); }).then(function (lr) {
          return SS.separate(lr[0], lr[1], {
            job: ajKey(st.from), signal: sig,
            onDownload: function (f) { ajStatus(t("stm.dl", { n: Math.round(f * 100) }), f); },
            onProgress: function (f, rest) {
              ajStatus(rest == null ? t("stm.working", { n: Math.round(f * 100) }) : t("stm.left", { n: Math.round(f * 100), t: C.fmtTime(rest).replace(/\.\d+$/, "") }), f);
            }
          });
        }).then(function (out) {
          if (parts === 2) out.inst = SS.inst([out.drums, out.bass, out.other]);
          return flacLoad().then(function (FL) {
            var made = [];
            return order.reduce(function (p, k, i) {
              return p.then(function () {
                if (sig.aborted) throw ajErr("cancelled");
                ajStatus(t("stm.save", { name: t("stm.k." + k) }), i / order.length);
                return flacBlob(FL, out[k], 44100).then(function (blob) {
                  made.push({ name: C.clipLine(base, 80) + " - " + (k === "inst" ? "instrumental" : k) + ".flac", blob: blob });
                });
              });
            }, Promise.resolve()).then(function () { return made; });
          });
        });
      }
      var bpm = st.bpm || 120, TM;
      return cut(tmLoad()).then(function (x) { TM = x; return TM.at22k(buf); }).then(function (x) {
        return TM.convert(x, { kind: st.chords === "off" ? "melody" : "poly", sens: st.sens || 3, quant: st.quant || 0, bpm: bpm, signal: sig,
                               onProgress: function (f) { ajStatus(t("tm.working", { n: Math.round(f * 100) }), f); } });
      }).then(function (notes) {
        var smf = N.writeSmf({ bpm: bpm, sig: 4, name: base, tracks: [{ name: base, ch: 0, prog: 0, notes: N.toBeats(notes, bpm) }] }, 1);
        return [{ name: C.clipLine(base, 80) + ".mid", blob: new Blob([smf], { type: "audio/midi" }) },
                { name: C.clipLine(base, 80) + ".notes.json", blob: new Blob([JSON.stringify(notes)], { type: "application/json" }) }];
      });
    });
    return job.then(function (files) {
      aj.ctrl = null; hideDlg("aj-dlg");
      return files;
    }, function (e) {
      aj.ctrl = null; hideDlg("aj-dlg");
      var code = e && e.code, known = ["outside", "notAllowed", "nofile", "cloud", "notaudio", "toolong", "busy", "cancelled", "download", "hash", "quota", "memory", "empty", "long"];
      throw ajErr(code === "long" ? "toolong" : known.indexOf(code) >= 0 ? code : "engine");
    });
  }

  // ---------- 9c. Books (Studio wave A2) ----------
  // A book is chapters, each an ordinary project (bk + kind), with opening
  // and closing credits. Its takes are stored as 24-bit FLAC (flac.js),
  // half the size of the WAV, bit for bit the same sound. Room tone: a
  // take of the quiet room chosen once per book; "fill the gaps" puts it
  // on a track of its own wherever the voice stops, so no digital silence
  // is left (ACX rejects it). Publishing is only read (its titles, people
  // and ISBN); the book keeps the link, never a copy.
  // flac.js loads on the first take in a book, so songs never pay for it
  var flacP = null;
  function flacLoad() {
    if (window.StudioFlac) return Promise.resolve(window.StudioFlac);
    if (!flacP) {
      flacP = new Promise(function (ok, fail) {
        var s = document.createElement("script");
        s.src = "flac.js?v=" + VER;
        s.onload = function () { if (window.StudioFlac) ok(window.StudioFlac); else fail(new Error("flac")); };
        s.onerror = function () { fail(new Error("flac.js")); };
        document.head.appendChild(s);
      });
      flacP.catch(function () { flacP = null; });
    }
    return flacP;
  }
  var RT_NAME = "roomtone";        // the name of a chapter's room tone source (and its file)
  var bookOpen = "", projTab = "songs", rtBufs = {};
  function findBook(id) { return C.books(data).filter(function (b) { return b.id === id; })[0] || null; }
  function putBook(b) { var x = C.normBook(Object.assign({}, b)); if (x) { put("books", x); save(); } }
  // a take as FLAC for a book, else WAV as always
  function takeBlob(chans, rate) {
    var wav = function () { return { blob: new Blob([C.wavBytes(chans, rate, 24)], { type: "audio/wav" }), ext: "wav" }; };
    if (!proj || !proj.bk) return Promise.resolve(wav());
    // a take is never lost: if flac.js cannot load (offline before it was cached), it is kept as WAV
    return flacLoad().then(function (FL) {
      return flacBlob(FL, chans, rate, function (x) { busy(t("bk.flac", { n: Math.floor(x * 100) })); }).then(function (blob) { return { blob: blob, ext: "flac" }; });
    }, wav);
  }
  function flacBlob(FL, chans, rate, pct) {
    return new Promise(function (res, rej) {
      var enc;
      try { enc = new FL.Encoder(chans, rate, 24); } catch (e) { rej(e); return; }
      var step = function () {
        try { if (enc.step(24)) { res(new Blob([enc.bytes()], { type: "audio/flac" })); return; } } catch (e) { rej(e); return; }
        if (pct) pct(enc.progress());
        soon(step);
      };
      step();
    });
  }
  // the effects a new chapter's voice track starts with (all NULL JSFX):
  // high-pass at 80 Hz, de-esser, a gentle compressor; the gate waits off
  // until the room needs it (Chris: noise handling only on a click)
  function voiceChain() {
    var u = function () { return C.newId("f", Math.random); };
    return [
      { u: u(), id: "filter", on: true, s: { "1": 80, "2": 0.7, "4": 1, "5": 1 } },
      { u: u(), id: "deesser", on: true, s: {} },
      { u: u(), id: "gate", on: false, s: { "1": -55, "5": -12 } },
      { u: u(), id: "dynamics", on: true, s: { "2": -24, "3": 2.5, "5": 15, "6": 120 } }
    ];
  }
  function makePart(bk, kind, name) {
    var p = C.normProject({ id: C.newId("p", Math.random), m: 0, name: name, bpm: C.DEFAULT.bpm, sig: C.DEFAULT.sig, bk: bk, kind: kind });
    put("projects", p);
    put("tracks", C.normTrack({ id: C.newId("t", Math.random), m: 0, p: p.id, name: t("bk.voice"), ord: 0, fx: voiceChain() }));
    return p.id;
  }
  function partLen(pid) { return C.fmtTime(C.projectEnd(C.ofProject(data, "clips", pid))).replace(/\.\d+$/, ""); }
  function newBook() {
    if (C.books(data).length >= C.MAX_BOOKS) { showToast(t("bk.maxBooks", { n: C.MAX_BOOKS })); return; }
    if (C.chapterCount(data) + 3 > C.MAX_CHAPTERS) { showToast(t("bk.maxCh", { n: C.MAX_CHAPTERS })); return; }
    askName(t("bk.nameAsk"), "", function (v) {
      var id = C.newId("b", Math.random), name = String(v || "").trim() || t("bk.new");
      var open = makePart(id, "open", t("bk.open")), ch1 = makePart(id, "chapter", t("bk.chapterN", { n: 1 })), close = makePart(id, "close", t("bk.close"));
      putBook({ id: id, m: 0, name: name, ch: [ch1], open: open, close: close, spec: "acx" });
      hideDlg("proj-dlg");
      openProject(C.find(data, "projects", ch1));
      openBook(id);
    });
  }
  function addChapter() {
    var b = findBook(bookOpen);
    if (!b) return;
    if (C.chapterCount(data) >= C.MAX_CHAPTERS) { showToast(t("bk.maxCh", { n: C.MAX_CHAPTERS })); return; }
    var n = C.bookParts(data, b).filter(function (x) { return x.kind === "chapter"; }).length + 1;
    var pid = makePart(b.id, "chapter", t("bk.chapterN", { n: n }));
    putBook(Object.assign({}, b, { ch: b.ch.concat([pid]) }));
    renderBook();
  }
  function moveChapter(pid, d) {
    var b = findBook(bookOpen);
    if (!b) return;
    var ids = C.bookParts(data, b).filter(function (x) { return x.kind === "chapter"; }).map(function (x) { return x.p.id; });
    var i = ids.indexOf(pid), j = i + d;
    if (i < 0 || j < 0 || j >= ids.length) return;
    ids[i] = ids[j]; ids[j] = pid;
    putBook(Object.assign({}, b, { ch: ids }));
    renderBook();
    var btn = document.querySelector('#book-parts [data-pid="' + pid + '"][data-d="' + d + '"]');
    if (btn && !btn.disabled) btn.focus();
  }
  // ---- Publishing (read only) ----
  function pubData() {
    var d = null;
    try { d = JSON.parse(localStorage.getItem("oros-publish-data") || "null"); } catch (e) { d = null; }
    if (!d || typeof d !== "object" || !Array.isArray(d.titles)) return [];
    var tombs = d.tombs && typeof d.tombs === "object" ? d.tombs : {};
    return d.titles.filter(function (x) {
      return x && typeof x.id === "string" && typeof x.t === "string" && !(typeof tombs[x.id] === "number" && tombs[x.id] >= (Number(x.m) || 0));
    }).sort(function (a, b) { return a.t.localeCompare(b.t); }).slice(0, 500);
  }
  function abEdition(ti, eid) {
    var f = (Array.isArray(ti.fmts) ? ti.fmts : []).filter(function (x) { return x && x.k === "ab"; });
    return f.filter(function (x) { return x.id === eid; })[0] || f[0] || null;
  }
  function people(ti, r) {
    return (Array.isArray(ti.ppl) ? ti.ppl : []).filter(function (p) { return p && p.r === r && typeof p.n === "string"; }).map(function (p) { return p.n; }).join(", ");
  }
  // ---- the dialogs ----
  function setProjTab(tab) {
    projTab = tab === "books" ? "books" : "songs";
    $("proj-tab-songs").setAttribute("aria-pressed", String(projTab === "songs"));
    $("proj-tab-books").setAttribute("aria-pressed", String(projTab === "books"));
    $("songs-pane").hidden = projTab !== "songs";
    $("books-pane").hidden = projTab !== "books";
  }
  function renderBooks() {
    var host = $("book-list"), list = C.books(data).slice().sort(function (a, b) { return b.m - a.m; });
    host.textContent = "";
    $("book-empty").hidden = list.length > 0;
    list.forEach(function (b) {
      var li = el("li", "row-item" + (proj && proj.bk === b.id ? " on" : "")), open = el("button", "row-open");
      open.type = "button";
      var parts = C.bookParts(data, b), sec = 0;
      parts.forEach(function (x) { sec += C.projectEnd(C.ofProject(data, "clips", x.p.id)); });
      open.appendChild(el("span", "row-title", b.name || t("bk.new")));
      open.appendChild(el("span", "row-desc", t("bk.desc", { n: parts.filter(function (x) { return x.kind === "chapter"; }).length,
        t: C.fmtTime(sec).replace(/\.\d+$/, ""), spec: t("bk.spec." + b.spec) })));
      open.addEventListener("click", function () { hideDlg("proj-dlg"); openBook(b.id); });
      li.appendChild(open);
      host.appendChild(li);
    });
  }
  function openBook(id) {
    if (!findBook(id)) return;
    bookOpen = id;
    renderBook();
    showDlg("book-dlg");
  }
  function iconBtn(icon, label, fn) {
    var b = el("button", "icon-btn small");
    b.type = "button"; b.innerHTML = ICON[icon]; setLabel(b, label);
    b.addEventListener("click", fn);
    return b;
  }
  function renderBook() {
    var b = findBook(bookOpen);
    if (!b) { if ($("book-dlg").open) hideDlg("book-dlg"); return; }
    $("book-title").textContent = b.name || t("bk.new");
    // Publishing
    var titles = pubData(), sel = $("book-pub"), ti = b.pub ? titles.filter(function (x) { return x.id === b.pub.t; })[0] : null;
    sel.textContent = "";
    var none = el("option", "", t("bk.pubNone")); none.value = ""; sel.appendChild(none);
    titles.forEach(function (x) { var o = el("option", "", C.clipLine(x.t, 80)); o.value = x.id; sel.appendChild(o); });
    if (b.pub && !ti) { var miss = el("option", "", "?"); miss.value = b.pub.t; sel.appendChild(miss); }
    sel.value = b.pub ? b.pub.t : "";
    var ed = ti ? abEdition(ti, b.pub.e) : null;
    $("book-pub-info").textContent = b.pub && !ti ? t("bk.pubMissing")
      : ti ? t("bk.pubInfo", { a: people(ti, "a") || "–", n: people(ti, "n") || "–", isbn: (ed && ed.isbn) || "–" }) : "";
    $("book-own").hidden = !!ti;
    var mt = b.meta || {};
    if (document.activeElement !== $("book-author")) $("book-author").value = mt.author || "";
    if (document.activeElement !== $("book-narrator")) $("book-narrator").value = mt.narrator || "";
    var spec = $("book-spec");
    if (!spec.options.length) C.BOOK_SPECS.forEach(function (k) { var o = el("option", "", t("bk.spec." + k)); o.value = k; spec.appendChild(o); });
    spec.value = b.spec;
    // the parts
    var host = $("book-parts"), parts = C.bookParts(data, b), chs = parts.filter(function (x) { return x.kind === "chapter"; });
    host.textContent = "";
    var n = 0;
    parts.forEach(function (x) {
      var p = x.p, li = el("li", "row-item" + (proj && proj.id === p.id ? " on" : "")), open = el("button", "row-open");
      open.type = "button";
      var k = x.kind === "chapter" ? t("bk.k.chapter", { n: ++n }) : t("bk.k." + x.kind);
      open.appendChild(el("span", "row-title", p.name || k));
      var ck = freshCheck(p.id), st = !ck ? (bookChecks[p.id] ? t("bk.st.old") : "") : SM.check(ck, b.spec).filter(function (c) { return !c.ok; }).length;
      var stTxt = typeof st === "number" ? (st ? t(st === 1 ? "bk.st.bad1" : "bk.st.bad", { spec: t("bk.spec." + b.spec), n: st }) : t("bk.st.ok", { spec: t("bk.spec." + b.spec) })) : st;
      open.appendChild(el("span", "row-desc" + (typeof st === "number" ? (st ? " bad" : " ok") : ""), t("bk.partDesc", { k: k, t: partLen(p.id) }) + (stTxt ? " · " + stTxt : "")));
      if (proj && proj.id === p.id) open.setAttribute("aria-current", "true");
      setLabel(open, t("bk.openPart") + ": " + (p.name || k));
      open.addEventListener("click", function () { hideDlg("book-dlg"); openProject(C.find(data, "projects", p.id)); });
      li.appendChild(open);
      if (x.kind === "chapter") {
        var i = chs.indexOf(x);
        var up = iconBtn("up", t("bk.up") + ": " + (p.name || k), function () { moveChapter(p.id, -1); });
        var dn = iconBtn("down", t("bk.down") + ": " + (p.name || k), function () { moveChapter(p.id, 1); });
        up.disabled = i === 0; dn.disabled = i === chs.length - 1;
        up.setAttribute("data-pid", p.id); up.setAttribute("data-d", "-1");
        dn.setAttribute("data-pid", p.id); dn.setAttribute("data-d", "1");
        li.appendChild(up); li.appendChild(dn);
        if (chs.length > 1) {
          var del = iconBtn("close", t("bk.delCh") + ": " + (p.name || k), function () { deleteProject(p.id); renderBook(); });
          del.classList.add("del-btn");
          li.appendChild(del);
        }
      }
      host.appendChild(li);
    });
    // room tone
    $("book-rt-state").textContent = !b.rt ? t("bk.rtNone")
      : t(b.rt.floor != null && b.rt.floor > -60 ? "bk.rtBad" : "bk.rtOk", { d: numTxt(b.rt.dur, 1), f: b.rt.floor != null ? numTxt(b.rt.floor, 1) : "–" });
    var here = proj && proj.bk === b.id, fill = $("book-fill");
    fill.textContent = here ? t("bk.fill", { name: proj.name || t("proj.untitled") }) : t("bk.fillNone");
    fill.disabled = !here || !b.rt;
    // delivery (wave A3)
    $("book-unnorm").hidden = !bookNormed(b);
    var kb = $("book-kbps");
    if (!kb.options.length) [192, 256, 320].forEach(function (n) { var o = el("option", "", t("bk.kbpsN", { n: n })); o.value = String(n); kb.appendChild(o); });
    kb.value = String([192, 256, 320].indexOf(prefs.bkKbps) >= 0 ? prefs.bkKbps : 192);
    var ka = $("book-aac");
    if (!ka.options.length) [64, 96, 128].forEach(function (n) { var o = el("option", "", t("bk.aacN", { n: n })); o.value = String(n); ka.appendChild(o); });
    ka.value = String(prefs.bkAac);
    // the length back to Publishing (wave A4), once an export measured it
    var len = bookLen[b.id], ti = b.pub ? pubData().filter(function (x) { return x.id === b.pub.t; })[0] : null, ed = ti ? abEdition(ti, b.pub.e) : null;
    var dur = $("book-dur");
    dur.hidden = !(len && ed && shellHas());
    if (!dur.hidden) {
      var mins = Math.max(1, Math.round(len / 60));
      dur.textContent = t(ed.dur === mins ? "bk.durSame" : "bk.dur", { n: mins });
      dur.disabled = ed.dur === mins;
    }
    var sp = b.sample ? C.find(data, "projects", b.sample.p) : null;
    $("book-sample-state").textContent = sp ? t("bk.sampleSet", { name: sp.name || t("proj.untitled"), a: C.fmtTime(b.sample.a).replace(/\.\d+$/, ""), b: C.fmtTime(b.sample.b).replace(/\.\d+$/, "") }) : t("bk.sampleNone");
    $("book-sample").disabled = !here;
    bookBtns(bookBusy);
  }
  function bookField(fn) {
    var b = findBook(bookOpen);
    if (!b) return;
    var x = JSON.parse(JSON.stringify(b));
    fn(x);
    putBook(x);
    renderBook();
  }
  // ---- room tone ----
  function useRoomTone() {
    var b = findBook(bookOpen), fs = fsApi();
    if (!b) return;
    if (!fs) { showToast(t("toast.noDisk")); return; }
    var c = selClip ? C.find(data, "clips", selClip) : null, buf = c && !C.isMidi(c) ? buffers[c.s] : null;
    if (!buf || c.len < 5) { showToast(t("bk.rtShort")); return; }
    var sr = buf.sampleRate, a0 = Math.max(0, Math.round(c.off * sr)), n = Math.min(Math.round(c.len * sr), buf.length - a0);
    if (n < sr * 5) { showToast(t("bk.rtShort")); return; }
    var mono = new Float32Array(n), chs = buf.numberOfChannels;
    for (var ch = 0; ch < chs; ch++) { var d = buf.getChannelData(ch); for (var i = 0; i < n; i++) mono[i] += d[a0 + i] / chs; }
    var rep = SM ? SM.analyse([mono], sr) : null, floor = rep && isFinite(rep.rms) ? rep.rms : null;
    var path = C.sourcePath(C.newId("r", Math.random), RT_NAME + " " + (b.name || ""), "flac"), old = b.rt && b.rt.path;
    busy(t("bk.flac", { n: 0 }));
    flacLoad().then(function (FL) {
      return flacBlob(FL, [mono], sr, function (x) { busy(t("bk.flac", { n: Math.floor(x * 100) })); });
    }).then(function (blob) {
      return Promise.resolve(fs.writeBlob(path, blob));
    }).then(function () {
      busy(null);
      var a = audio();
      if (a) { var rb = a.createBuffer(1, n, sr); rb.copyToChannel(mono, 0); rtBufs[path] = rb; }
      bookField(function (x) { x.rt = { path: path, dur: n / sr }; if (floor != null) x.rt.floor = Math.max(-200, floor); });
      // the chapters keep copies of their own, so the old file can go
      if (old && old !== path && typeof fs.rm === "function") { try { Promise.resolve(fs.rm(old)).catch(function () {}); } catch (e) {} }
      showToast(t("bk.rtSaved"));
    }, function () { busy(null); showToast(t("bk.fail")); });
  }
  function rtBuffer(b) {
    if (rtBufs[b.rt.path]) return Promise.resolve(rtBufs[b.rt.path]);
    var fs = fsApi();
    if (!fs) return Promise.reject(new Error("nodisk"));
    return Promise.resolve(fs.readBlob(b.rt.path)).then(function (blob) { return blob.arrayBuffer(); }).then(decode).then(function (buf) { rtBufs[b.rt.path] = buf; return buf; });
  }
  // the spans of the chapter where no voice clip plays, from 0 to the end,
  // plus a 2 s tail: [[a, b]] (seconds)
  function voiceGaps(clips, end) {
    var iv = clips.map(function (c) { return [c.at, C.clipEnd(c)]; }).sort(function (x, y) { return x[0] - y[0]; }), out = [], pos = 0;
    iv.forEach(function (v) { if (v[0] - pos >= 0.02) out.push([pos, v[0]]); pos = Math.max(pos, v[1]); });
    if (iv.length) out.push([pos, Math.min(C.MAX_SEC, pos + 2)]);
    else if (end > 0) out.push([0, end]);
    return out.filter(function (g) { return g[1] - g[0] >= 0.02; });
  }
  function fillGaps() {
    var b = findBook(bookOpen);
    if (!b || !proj || proj.bk !== b.id) { showToast(t("bk.notChapter")); return; }
    if (!b.rt) { showToast(t("bk.needRt")); return; }
    var fs = fsApi();
    if (!fs) { showToast(t("toast.noDisk")); return; }
    var pid = proj.id, src = C.ofProject(data, "sources", pid).filter(function (s) { return s.name === RT_NAME; })[0];
    busy(t("busy.saveTake"));
    rtBuffer(b).then(function (rbuf) {
      if (src) return { src: src, buf: rbuf };
      return Promise.resolve(fs.readBlob(b.rt.path)).then(function (blob) { return addSource(RT_NAME, "flac", blob, rbuf); }).then(function (s) { return { src: s, buf: rbuf }; });
    }).then(function (r) {
      busy(null);
      if (!proj || proj.id !== pid) return;
      var srcIds = {};
      C.ofProject(data, "sources", pid).forEach(function (s) { if (s.name === RT_NAME) srcIds[s.id] = 1; });
      var all = projClips(), rtTr = tracks().filter(function (tr) { var cs = clipsOf(tr.id); return cs.length && cs.every(function (c) { return srcIds[c.s]; }); })[0];
      var voice = all.filter(function (c) { return !C.isMidi(c) && !srcIds[c.s]; });
      var gaps = voiceGaps(voice, songLen()), dur = r.buf.duration, count = 0;
      if (!gaps.length) { showToast(t("bk.noGaps")); return; }
      var old = rtTr ? clipsOf(rtTr.id).length : 0, need = 0;
      gaps.forEach(function (g) { need += Math.ceil((g[1] - g[0]) / Math.max(0.5, dur - 0.5)); });
      if (all.length - old + need > C.MAX_CLIPS) { showToast(t("toast.maxClips", { n: C.MAX_CLIPS })); return; }
      edit(function () {
        if (!rtTr) rtTr = addTrack(t("bk.rtTrack"));
        if (!rtTr) return;
        clipsOf(rtTr.id).forEach(function (c) { remove("clips", c.id); });
        var k = 0;
        gaps.forEach(function (g) {
          var pos = g[0];
          while (g[1] - pos >= 0.005) {
            var off = dur > 2 ? ((k * 7.31) % (dur - 1)) : 0, len = Math.min(g[1] - pos, dur - off), f = Math.min(0.01, len / 4);
            put("clips", C.normClip({ id: C.newId("c", Math.random), m: 0, p: pid, t: rtTr.id, s: r.src.id, at: pos, off: off, len: len, fi: f, fo: f }));
            pos += len; k++;
          }
          count++;
        });
      });
      showToast(t("bk.filled", { n: count }));
      renderBook();
    }, function (e) { busy(null); showToast(e && e.message === "nodisk" ? t("toast.noDisk") : t("bk.fail")); });
  }
  // ---- deleting a whole book (with undo, like a project) ----
  function deleteBook() {
    var b = findBook(bookOpen);
    if (!b) return;
    var pids = C.bookParts(data, b).map(function (x) { return x.p.id; }), keep = { books: [Object.assign({}, b)] };
    C.LISTS.forEach(function (key) {
      keep[key] = key === "projects" ? pids.map(function (id) { return Object.assign({}, C.find(data, "projects", id)); })
        : data[key].filter(function (x) { return pids.indexOf(x.p) >= 0; }).map(function (x) { return Object.assign({}, x); });
    });
    var paths = keep.sources.map(function (s) { return s.path; }).concat(b.rt ? [b.rt.path] : []);
    if (proj && proj.bk === b.id) openProject(null);
    hideDlg("book-dlg");
    var part = C.emptyData(), now = Date.now();
    Object.keys(keep).forEach(function (key) { keep[key].forEach(function (x) { part.tombs[x.id] = Math.max(now, x.m); }); });
    data = C.mergeStudio(data, part);
    save();
    renderAll();
    var timer = setTimeout(function () {
      if (findBook(b.id)) return;
      var fs = fsApi();
      if (fs && typeof fs.rm === "function") paths.forEach(function (p) { try { Promise.resolve(fs.rm(p)).catch(function () {}); } catch (e) {} });
    }, 9000);
    undoToast(t("bk.deleted"), function () {
      clearTimeout(timer);
      var back = C.emptyData();
      back.books = [];
      Object.keys(keep).forEach(function (key) {
        keep[key].forEach(function (x) { x.m = Math.max(Date.now(), (data.tombs[x.id] || 0) + 1); back[key].push(x); });
      });
      data = C.mergeStudio(data, back);
      save();
      renderAll();
      openBook(b.id);
    });
  }

  // ---------- 9d. Check, normalise and deliver a book (Studio wave A3) ----------
  // Every part is mixed as the export would (offline, the whole project,
  // effects and master), measured by meter.js and checked against the
  // book's spec. Normalising adds two NULL effects at the end of a part's
  // master chain, a gain (channel_utility) that brings the RMS to -20 dBFS
  // and a true-peak limiter at -3.5 dB, so the takes never change and one
  // click takes them out again. Delivery writes MP3 (CBR, mono, 44.1 kHz,
  // full ID3) per part, the retail sample, a 2400 px cover and a report to
  // /internal/Studio/Books/<book>/, and checks each MP3 again after encoding.
  var NORM_TO = -20, NORM_CEIL = -3.5, BOOK_RATE = 44100, BOOKS_DIR = "/internal/Studio/Books";
  var bookChecks = {};             // project id → { rep, sig } (this device only, never synced)
  var bookBusy = false;
  function projSig(pid) {
    return JSON.stringify({ project: C.find(data, "projects", pid), tracks: C.ofProject(data, "tracks", pid),
      sources: C.ofProject(data, "sources", pid), clips: C.ofProject(data, "clips", pid) }, function (k, v) { return k === "m" ? undefined : v; });
  }
  function freshCheck(pid) { var c = bookChecks[pid]; return c && c.sig === projSig(pid) ? c.rep : null; }
  function isNormFx(x) { return /^fnorm/.test(x.u); }
  // open a part and wait for its audio
  function openPart(pid) {
    if (!proj || proj.id !== pid) openProject(C.find(data, "projects", pid));
    return loadProjectAudio().then(function () { return proj && proj.id === pid; });
  }
  // the open part as heard, whole (a loop does not cut it): [L, R] or null when empty
  function mixPart(rate) {
    var clips = projClips(), r = C.exportRange(Object.assign({}, proj, { loop: { on: false, a: 0, b: 0 } }), clips);
    if (r.b - r.a < C.MIN_LEN) return Promise.resolve(null);
    if (clips.some(function (c) { return !C.isMidi(c) && C.clipEnd(c) > r.a && c.at < r.b && !buffers[c.s]; })) return Promise.reject(new Error("missing"));
    if (!mixLong(r, rate)) return renderMix(r, rate);
    // a part over an hour: mixed in parts straight into one mono buffer (a book is mono)
    var mono = new Float32Array(C.partPlan(r, rate).reduce(function (n, p) { return n + p.len; }, 0));
    return mixParts(r, rate, function (chans, off) { mono.set(monoOf(chans), off); }).then(function () { return [mono]; });
  }
  function analyseP(chans, rate) {
    return new Promise(function (res, rej) {
      var A;
      try { A = new SM.Analysis(chans, rate); } catch (e) { rej(e); return; }
      var step = function () {
        try { if (A.step(rate * 4)) { res(A.result()); return; } } catch (e) { rej(e); return; }
        soon(step);
      };
      step();
    });
  }
  function monoOf(chans) {
    if (chans.length < 2) return chans[0];
    var a = chans[0], b = chans[1], m = new Float32Array(a.length);
    for (var i = 0; i < a.length; i++) m[i] = (a[i] + b[i]) * 0.5;
    return m;
  }
  function checkPart(pid) {
    return mixPart(BOOK_RATE).then(function (chans) {
      if (!chans) { delete bookChecks[pid]; return null; }
      return analyseP([monoOf(chans)], BOOK_RATE).then(function (rep) { bookChecks[pid] = { rep: rep, sig: projSig(pid) }; return rep; });
    });
  }
  // fn(part, i, n) → Promise, one part after another; the project that was open comes back
  function eachPart(b, label, fn) {
    if (bookBusy) return Promise.resolve();
    var parts = C.bookParts(data, b), back = proj ? proj.id : "", i = 0, problems = [];
    bookBusy = true; bookBtns(true);
    var next = function () {
      if (i >= parts.length) return Promise.resolve();
      var x = parts[i], name = x.p.name || t("proj.untitled");
      $("book-check-state").textContent = t(label, { i: i + 1, n: parts.length, name: name });
      busy(t(label, { i: i + 1, n: parts.length, name: name }));
      return openPart(x.p.id).then(function (ok) { return ok ? fn(x, i, parts.length) : null; }).then(null, function (e) {
        problems.push(t(e && e.message === "missing" ? "bk.missing" : e && e.message === "fullfx" ? "bk.fullFx" : "bk.failPart", { name: name }));
      }).then(function () { i++; return next(); });
    };
    return next().then(function () {
      bookBusy = false; bookBtns(false); busy(null);
      if (back && C.find(data, "projects", back) && (!proj || proj.id !== back)) openProject(C.find(data, "projects", back));
      renderBook();
      if (problems.length) $("book-check-state").textContent = problems.join(" ");
      return problems;
    });
  }
  function bookBtns(on) { ["book-check", "book-norm", "book-unnorm", "book-export", "book-m4b", "book-addch", "book-fill", "book-rt-use", "book-del"].forEach(function (id) { if ($(id)) $(id).disabled = on; }); }
  function checkBook() {
    var b = findBook(bookOpen);
    if (b) eachPart(b, "bk.checking", function (x) { return checkPart(x.p.id); }).then(function (pr) { if (!pr || !pr.length) bookSummary(b); });
  }
  function bookSummary(b) {
    var bad = 0, done = 0;
    C.bookParts(data, b).forEach(function (x) {
      var rep = freshCheck(x.p.id);
      if (!rep) return;
      done++;
      if (SM.check(rep, b.spec).some(function (c) { return !c.ok; })) bad++;
    });
    $("book-check-state").textContent = !done ? "" : bad ? t(bad === 1 ? "bk.sumBad1" : "bk.sumBad", { n: bad, spec: t("bk.spec." + b.spec) }) : t("bk.sumOk", { spec: t("bk.spec." + b.spec) });
  }
  function normFx(g) {
    var gin = clamp(Math.round(g * 10) / 10, -12, 18), gout = clamp(Math.round((g - gin) * 10) / 10, -12, 12);
    return [{ u: C.newId("fnormg", Math.random), id: "channel_utility", on: true, s: { "2": gin, "6": 0, "12": gout } },
            // threshold = ceiling: the NULL Limiter drives by ceiling - threshold, so 0 dB drive here
            { u: C.newId("fnorml", Math.random), id: "limiter", on: true, s: { "1": 0, "2": NORM_CEIL, "3": NORM_CEIL, "4": 200, "5": 2, "6": 1 } }];
  }
  function normaliseBook() {
    var b = findBook(bookOpen);
    if (!b) return;
    eachPart(b, "bk.norming", function (x) {
      var pid = x.p.id;
      setProject({ fx: proj.fx.filter(function (f) { return !isNormFx(f); }) });
      return mixPart(BOOK_RATE).then(function (chans) {
        if (!chans) return null;
        return analyseP([monoOf(chans)], BOOK_RATE).then(function (rep) {
          var g = SM.gainFor(rep, b.spec, NORM_TO);
          if (!g || !isFinite(g.gain)) return null;
          if (proj.fx.length + 2 > C.MAX_FX) throw new Error("fullfx");
          setProject({ fx: proj.fx.concat(normFx(g.gain)) });
          return checkPart(pid);
        });
      });
    }).then(function (pr) { if (!pr || !pr.length) { bookSummary(b); showToast(t("bk.normDone")); } });
  }
  function unnormaliseBook() {
    var b = findBook(bookOpen);
    if (!b || bookBusy) return;
    C.bookParts(data, b).forEach(function (x) {
      var p = C.find(data, "projects", x.p.id);
      if (p.fx.some(isNormFx)) put("projects", Object.assign({}, p, { fx: p.fx.filter(function (f) { return !isNormFx(f); }) }));
    });
    save(); renderAll(); renderBook();
  }
  function bookNormed(b) { return C.bookParts(data, b).some(function (x) { return x.p.fx.some(isNormFx); }); }
  function setSample() {
    var b = findBook(bookOpen);
    if (!b) return;
    if (!proj || proj.bk !== b.id || !proj.loop.on || proj.loop.b - proj.loop.a < 60 || proj.loop.b - proj.loop.a > 300) { showToast(t("bk.sampleBad")); return; }
    bookField(function (x) { x.sample = { p: proj.id, a: proj.loop.a, b: proj.loop.b }; });
  }
  // ---- what Publishing (or the book itself) says about the book ----
  var LANG3 = { el: "ell", en: "eng", de: "deu", fr: "fra", es: "spa", it: "ita" };
  function bookMeta(b) {
    var ti = b.pub ? pubData().filter(function (x) { return x.id === b.pub.t; })[0] : null, mt = b.meta || {};
    var ed = ti ? abEdition(ti, b.pub.e) : null;
    var year = ti && /^\d{4}/.test(ti.rel || "") ? ti.rel.slice(0, 4) : mt.year ? String(mt.year) : "";
    var lang = ti && LANG3[String(ti.lang || "").slice(0, 2)] || (mt.lang && (LANG3[mt.lang] || (mt.lang.length === 3 ? mt.lang : ""))) || "";
    return { title: (ti && ti.t) || b.name, author: ti ? people(ti, "a") : mt.author || "", narrator: ti ? people(ti, "n") : mt.narrator || "",
             isbn: (ed && ed.isbn) || "", year: year, lang: lang, cov: ti && ti.cov ? "/internal/Publishing/Covers/" + ti.cov : "" };
  }
  // the cover as a square JPEG of `size` px (the picture fits inside, white around it)
  function coverJpeg(path, size) {
    var fs = fsApi();
    if (!path || !fs || typeof createImageBitmap !== "function") return Promise.resolve(null);
    return Promise.resolve(fs.readBlob(path)).then(function (blob) { return blob ? createImageBitmap(blob) : null; }).then(function (img) {
      if (!img) return null;
      var cv = document.createElement("canvas"); cv.width = cv.height = size;
      var g = cv.getContext("2d"), k = Math.min(size / img.width, size / img.height), w = img.width * k, h = img.height * k;
      g.fillStyle = "#fff"; g.fillRect(0, 0, size, size);
      g.imageSmoothingQuality = "high";
      g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      return new Promise(function (res) { cv.toBlob(function (bl) { res(bl); }, "image/jpeg", 0.9); });
    }).then(function (bl) { return bl ? bl.arrayBuffer().then(function (ab) { return new Uint8Array(ab); }) : null; }, function () { return null; });
  }
  function encodeMp3(mono, kbps, tags) {
    return new Promise(function (res, rej) {
      var enc;
      try { enc = new E.Mp3Encoder([mono], BOOK_RATE, kbps, { title: tags.title, tags: tags }); } catch (e) { rej(e); return; }
      var step = function () {
        try { if (enc.step(80)) { res(enc.bytes()); return; } } catch (e) { rej(e); return; }
        soon(step);
      };
      step();
    });
  }
  function reportLine(name, rep, spec) {
    var rows = SM.check(rep, spec), bad = rows.filter(function (c) { return !c.ok; });
    return name + "  " + C.fmtTime(rep.dur).replace(/\.\d+$/, "") + "  RMS " + numTxt(rep.rms, 1) + " dBFS  " + t("ld.r.tp") + " " + numTxt(rep.tp, 1) +
      "  " + t("ld.r.floor") + " " + (isFinite(rep.floor) ? numTxt(rep.floor, 1) : "–") + "  " +
      (bad.length ? t(bad.length === 1 ? "bk.st.bad1" : "bk.st.bad", { spec: t("bk.spec." + spec), n: bad.length }) + ": " + bad.map(function (c) { return t("ld.c." + c.k, { v: c.k === "dur" ? numTxt(c.v / 60, 1) : c.k === "clip" ? String(c.v) : numTxt(c.v, 1), lo: c.lo == null ? "" : numTxt(c.lo, 1), hi: c.k === "dur" ? numTxt(c.hi / 60, 0) : numTxt(c.hi, 1) }); }).join("; ")
        : t("bk.st.ok", { spec: t("bk.spec." + spec) }));
  }
  function exportBook() {
    var b = findBook(bookOpen), fs = fsApi();
    if (!b) return;
    if (!fs) { showToast(t("toast.noDisk")); return; }
    var back = proj ? proj.id : "";
    var meta = bookMeta(b), kbps = [192, 256, 320].indexOf(prefs.bkKbps) >= 0 ? prefs.bkKbps : 192;
    var dir = BOOKS_DIR + "/" + C.fileName(b.name || meta.title, "x").replace(/\.x$/, ""), lines = [], apic = null, wrote = 0, total = 0;
    var mk = function (p) { return Promise.resolve(fs.mkdir ? fs.mkdir(p) : null).then(null, function () {}); };
    var put2 = function (name, bytes, type) { return Promise.resolve(fs.writeBlob(dir + "/" + name, new Blob([bytes], { type: type }))).then(function () { wrote++; }); };
    var pad = function (n) { return n < 10 ? "0" + n : String(n); };
    var tagsFor = function (title, track) {
      var tg = { title: title, album: meta.title, artist: meta.author, albumArtist: meta.author, composer: meta.narrator, genre: "Audiobook",
                 date: meta.year, lang: meta.lang, tool: "orOS Studio" };
      if (track) tg.track = track;
      if (meta.isbn) tg.txxx = [{ desc: "ISBN", value: meta.isbn }];
      if (apic) tg.cover = { mime: "image/jpeg", bytes: apic, type: 3 };
      return tg;
    };
    lines.push(meta.title + (meta.author ? " · " + meta.author : "") + (meta.narrator ? " · " + t("bk.narrator") + ": " + meta.narrator : ""));
    lines.push(t("bk.spec") + ": " + t("bk.spec." + b.spec) + " · MP3 " + kbps + " kbit/s CBR, mono, 44.1 kHz");
    lines.push("");
    mk(BOOKS_DIR).then(function () { return mk(dir); }).then(function () {
      return coverJpeg(meta.cov, 1400).then(function (c) { apic = c; });
    }).then(function () {
      return eachPart(b, "bk.exporting", function (x, i, n) {
        var name = C.fileName(pad(i + 1) + " " + (x.p.name || t("proj.untitled")), "mp3");
        return mixPart(BOOK_RATE).then(function (chans) {
          if (!chans) { lines.push(t("bk.emptyPart", { name: x.p.name })); return null; }
          return encodeMp3(monoOf(chans), kbps, tagsFor(x.p.name || name, (i + 1) + "/" + n)).then(function (bytes) {
            return put2(name, bytes, "audio/mpeg").then(function () { return decode(bytes.slice().buffer); });
          }).then(function (buf) {
            total += buf.duration;
            return analyseP([buf.getChannelData(0)], buf.sampleRate);        // the file as it will be heard
          }).then(function (rep) { lines.push(reportLine(name, rep, b.spec)); });
        });
      });
    }).then(function () {
      var s = b.sample;
      if (!s || !C.find(data, "projects", s.p)) return null;
      return openPart(s.p).then(function (ok) {
        if (!ok) return null;
        var clips = projClips();
        if (clips.some(function (c) { return !C.isMidi(c) && C.clipEnd(c) > s.a && c.at < s.b && !buffers[c.s]; })) return null;
        return renderMix({ a: s.a, b: s.b }, BOOK_RATE).then(function (chans) {
          return encodeMp3(monoOf(chans), kbps, tagsFor(meta.title + " (sample)", ""));
        }).then(function (bytes) { lines.push("retail-sample.mp3  " + C.fmtTime(s.b - s.a).replace(/\.\d+$/, "")); return put2("retail-sample.mp3", bytes, "audio/mpeg"); });
      });
    }).then(function () {
      return coverJpeg(meta.cov, 2400).then(function (c) { if (c) { lines.push("cover.jpg  2400 × 2400"); return put2("cover.jpg", c, "image/jpeg"); } lines.push(t("bk.noCover")); });
    }).then(function () {
      return put2("report.txt", new TextEncoder().encode(lines.join("\n") + "\n"), "text/plain");
    }).then(function () {
      if (back && C.find(data, "projects", back) && (!proj || proj.id !== back)) openProject(C.find(data, "projects", back));
      if (total) { bookLen[b.id] = total; renderBook(); }
      $("book-check-state").textContent = t("bk.exported", { n: wrote, path: dir });
      showToast(t("bk.exportDone"));
    }, function () { bookBusy = false; bookBtns(false); busy(null); showToast(t("bk.fail")); });
  }

  // One M4B for the whole book (wave A4): every part mixed in turn, encoded by our own AAC
  // encoder into one stream (a chapter starts where its part starts), then written by
  // studio/mp4.js with both kinds of chapters, the tags and the cover.
  var bookLen = {};                // book id → seconds of the last export (this device, never synced)
  // aac.js and mp4.js load on the first M4B export, so opening Studio never pays for them
  // BYHAND-1 (ΑΥΤ-4): NULL JSFX's rhythm reference, by hand (the same
  // nullfx/rhythms.json the Assistant's music_rhythms reads). rhythms.js
  // loads on the first open.
  var rhP = null;
  function openRhythms() {
    if (!rhP) {
      rhP = new Promise(function (ok, fail) {
        if (window.StudioRhythms) { ok(); return; }
        var s = document.createElement("script");
        s.src = "rhythms.js?v=" + VER;
        s.onload = function () { if (window.StudioRhythms) ok(); else fail(new Error("rhythms")); };
        s.onerror = function () { fail(new Error("rhythms")); };
        document.head.appendChild(s);
      });
      rhP.catch(function () { rhP = null; });
    }
    rhP.then(function () { window.StudioRhythms.open({ lang: LANG, url: "nullfx/rhythms.json" }); },
             function () { showToast(t("rh.fail")); });
  }
  var AAC = null, MP4 = null, m4bP = null;
  function m4bLoad() {
    if (window.StudioAac && window.StudioMp4) { AAC = window.StudioAac; MP4 = window.StudioMp4; return Promise.resolve(); }
    if (!m4bP) {
      var load = function (f, name) {
        if (window[name]) return Promise.resolve();
        return new Promise(function (ok, fail) {
          var s = document.createElement("script");
          s.src = f + "?v=" + VER;
          s.onload = function () { if (window[name]) ok(); else fail(new Error(f)); };
          s.onerror = function () { fail(new Error(f)); };
          document.head.appendChild(s);
        });
      };
      m4bP = load("aac.js", "StudioAac").then(function () { return load("mp4.js", "StudioMp4"); }).then(function () {
        AAC = window.StudioAac; MP4 = window.StudioMp4;
      });
      m4bP.catch(function () { m4bP = null; });
    }
    return m4bP;
  }
  function pushSlices(st, mono, done) {
    var at = 0, step = BOOK_RATE * 5;
    return new Promise(function (res, rej) {
      var go = function () {
        try {
          st.push([mono.subarray(at, Math.min(mono.length, at + step))]);
          at += step;
          if (done) done(Math.min(1, at / mono.length));
          if (at >= mono.length) { res(); return; }
        } catch (e) { rej(e); return; }
        setTimeout(go, 0);
      };
      go();
    });
  }
  function exportM4b() {
    var b = findBook(bookOpen), fs = fsApi();
    if (!b || bookBusy) return;
    if (!fs) { showToast(t("toast.noDisk")); return; }
    m4bLoad().then(function () { m4bRun(b, fs); }, function () { showToast(t("bk.fail")); });
  }
  function m4bRun(b, fs) {
    if (!findBook(b.id) || bookBusy) return;
    var meta = bookMeta(b), kbps = prefs.bkAac, st = new AAC.Stream(1, BOOK_RATE, kbps), chapters = [], cover = null;
    var dir = BOOKS_DIR + "/" + C.fileName(b.name || meta.title, "x").replace(/\.x$/, ""), name = C.fileName(meta.title || b.name, "m4b");
    var mk = function (p) { return Promise.resolve(fs.mkdir ? fs.mkdir(p) : null).then(null, function () {}); };
    mk(BOOKS_DIR).then(function () { return mk(dir); }).then(function () {
      return coverJpeg(meta.cov, 1400).then(function (c) { cover = c; });
    }).then(function () {
      return eachPart(b, "bk.m4bMixing", function (x, i, n) {
        return mixPart(BOOK_RATE).then(function (chans) {
          if (!chans) return null;
          chapters.push({ at: st.n / BOOK_RATE, title: x.p.name || t("proj.untitled") });
          var label = t("bk.m4bEncoding", { i: i + 1, n: n, name: x.p.name || t("proj.untitled") });
          return pushSlices(st, monoOf(chans), function (f) { busy(label + " " + Math.floor(f * 100) + "%"); });
        });
      });
    }).then(function (problems) {
      if (problems && problems.length) return null;
      if (!st.n) { showToast(t("bk.m4bEmpty")); return null; }
      st.end();
      var out = MP4.audiobook({ asc: st.asc(), rate: BOOK_RATE, ch: 1, delay: st.delay, samples: st.n, units: st.units(), chapters: chapters,
        tags: { title: meta.title, artist: meta.author, album: meta.title, composer: meta.narrator, year: meta.year, genre: "Audiobook" },
        cover: cover ? { bytes: cover } : null });
      return Promise.resolve(fs.writeBlob(dir + "/" + name, new Blob(out.parts, { type: "audio/mp4" }))).then(function () {
        bookLen[b.id] = out.secs;
        renderBook();
        $("book-check-state").textContent = t("bk.m4bDone", { name: name, path: dir, n: out.chapters.length, d: C.fmtTime(out.secs).replace(/\.\d+$/, "") });
        showToast(t("bk.exportDone"));
      });
    }).then(null, function () { bookBusy = false; bookBtns(false); busy(null); showToast(t("bk.fail")); });
  }
  // Publishing asks before it writes the length into the audiobook edition
  function bookDurToPublishing() {
    var b = findBook(bookOpen), len = b && bookLen[b.id];
    if (!b || !len || !b.pub) return;
    var ti = pubData().filter(function (x) { return x.id === b.pub.t; })[0], ed = ti ? abEdition(ti, b.pub.e) : null;
    if (!ed) return;
    shellOpen("publish", { abDur: { title: ti.id, fmt: ed.id, min: Math.max(1, Math.round(len / 60)), from: b.name || "" } });
  }

  // ---------- 10. Dialogs ----------
  function showDlg(id) {
    var d = $(id);
    if (d.open) return;
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }
  function hideDlg(id) { var d = $(id); if (d.close) d.close(); else d.removeAttribute("open"); }

  function radioChips(host, values, curVal, label, onPick) {
    host.innerHTML = "";
    values.forEach(function (v) {
      var on = v === curVal;
      var b = el("button", "chip" + (on ? " on" : ""), label(v));
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
      b.addEventListener("click", function () { onPick(v); });
      host.appendChild(b);
    });
    host.onkeydown = function (e) {
      var d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : (e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0);
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      var i = values.indexOf(curVal), j = (i + d + values.length) % values.length;
      onPick(values[j]);
      var nb = host.querySelectorAll('[role="radio"]')[j];
      if (nb) nb.focus();
    };
  }

  // Projects
  function openProjects() { setProjTab(proj && proj.bk ? "books" : projTab); renderProjects(); showDlg("proj-dlg"); }
  function renderProjects() {
    var host = $("proj-list"), list = C.newestFirst(data.projects.filter(function (p) { return !p.bk; }));
    renderBooks();
    renderProjTpls();                                                            // E6
    if ($("oros-save")) $("oros-save").disabled = !proj;
    host.innerHTML = "";
    $("proj-empty").hidden = list.length > 0;
    list.forEach(function (p) {
      var li = el("li", "row-item" + (proj && proj.id === p.id ? " on" : ""));
      var open = el("button", "row-open");
      open.type = "button";
      open.appendChild(el("span", "row-title", p.name || t("proj.untitled")));
      var n = C.ofProject(data, "tracks", p.id).length;
      var len = C.fmtTime(C.projectEnd(C.ofProject(data, "clips", p.id))).replace(/\.\d+$/, "");
      open.appendChild(el("span", "row-desc", t("proj.desc", { n: n, t: len })));
      if (proj && proj.id === p.id) open.setAttribute("aria-current", "true");
      setLabel(open, t("btn.open") + ": " + (p.name || t("proj.untitled")));
      open.addEventListener("click", function () { hideDlg("proj-dlg"); openProject(C.find(data, "projects", p.id)); });
      li.appendChild(open);
      var del = el("button", "icon-btn del-btn");
      del.type = "button"; del.innerHTML = ICON.close;
      setLabel(del, t("btn.delProject") + ": " + (p.name || t("proj.untitled")));
      del.addEventListener("click", function () { deleteProject(p.id); });
      li.appendChild(del);
      host.appendChild(li);
    });
  }
  function newProject() {
    hideDlg("proj-dlg");
    proj = null;
    ensureProject();
  }
  function deleteProject(pid) {
    var p = C.find(data, "projects", pid);
    if (!p) return;
    var keep = {};
    C.LISTS.forEach(function (key) { keep[key] = key === "projects" ? [p] : C.ofProject(data, key, pid).map(function (x) { return Object.assign({}, x); }); });
    var paths = keep.sources.map(function (s) { return s.path; });
    if (p.ref) paths.push(p.ref.path);                                           // E7
    var pep = window.StudioPodcast ? window.StudioPodcast.normEp(p.ep) : null;
    if (pep && pep.file) paths.push(pep.file, pep.file.replace(/\.mp3$/, ".vtt"));
    if (proj && proj.id === pid) openProject(null);
    var part = C.emptyData(), now = Date.now();
    C.LISTS.forEach(function (key) { keep[key].forEach(function (x) { part.tombs[x.id] = Math.max(now, x.m); }); });
    data = C.mergeStudio(data, part);
    save();
    renderProjects(); renderAll();
    removeFilesLater(pid, paths);
    undoToast(t("toast.projDeleted"), function () {
      clearTimeout(pendingRm[pid]); delete pendingRm[pid];
      var back = C.emptyData();
      C.LISTS.forEach(function (key) {
        keep[key].forEach(function (x) { x.m = Math.max(Date.now(), (data.tombs[x.id] || 0) + 1); back[key].push(x); });
      });
      data = C.mergeStudio(data, back);
      save();
      openProject(C.find(data, "projects", pid));
      renderProjects();
    });
  }

  // Name prompt
  var nameDone = null;
  function askName(title, value, done) {
    $("name-title").textContent = title;
    $("name-in").value = value || "";
    nameDone = done;
    showDlg("name-dlg");
    setTimeout(function () { $("name-in").focus(); $("name-in").select(); }, 0);
  }
  function renameProject() {
    if (!ensureProject()) return;
    askName(t("name.project"), proj.name, function (v) { setProject({ name: v }); });
  }

  // Track settings
  var dlgTrack = "";
  function openTrack(tid) {
    dlgTrack = tid; selTrack = tid;
    renderTrackDlg();
    showDlg("track-dlg");
  }
  function renderTrackDlg() {
    var tr = C.find(data, "tracks", dlgTrack);
    if (!tr) { hideDlg("track-dlg"); return; }
    $("track-title").textContent = tr.name;
    var host = $("track-colors");
    radioChips(host, C.COLORS, tr.rgb ? "" : tr.color, function () { return ""; }, function (v) { setTrack(tr.id, { color: v, rgb: undefined }); renderTrackDlg(); });   // R7: a swatch replaces an exact colour
    if (document.activeElement !== $("track-rgb")) $("track-rgb").value = tr.rgb || tr.color;
    [].forEach.call(host.querySelectorAll("button"), function (b, i) {
      b.className += " swatch"; b.style.background = C.COLORS[i]; setLabel(b, t("sec.color") + " " + (i + 1));
    });
    var vi = $("tvol-in"), pi = $("tpan-in");
    if (document.activeElement !== vi) vi.value = String(tr.vol);
    if (document.activeElement !== pi) pi.value = String(tr.pan);
    $("tvol-out").textContent = dbTxt(tr.vol);
    $("tpan-out").textContent = panTxt(tr.pan);
    var n = FX.count(tr.fx);
    $("track-fx").textContent = t("fx.open") + (n ? " · " + n : "");
    $("track-auto").textContent = t("au.show") + ((tr.auto || []).length ? " · " + tr.auto.length : "");
    var inst = isInst(tr), is = $("track-inst");
    $("track-inst-sec").hidden = !inst;
    $("track-midi-row").hidden = !inst;
    $("track-as").hidden = !asSlot(tr) || !fsApi();        // E8
    if (inst) {
      if (is.querySelectorAll("option").length !== soundCount()) fillSounds(is);
      is.value = soundValue(is, tr);
      $("track-midi").disabled = !clipsOf(tr.id).some(C.isMidi);
    }
    var trs = tracks();
    $("track-up").disabled = trs[0] && trs[0].id === tr.id;
    $("track-down").disabled = trs.length && trs[trs.length - 1].id === tr.id;
  }

  // LAT-1 (ΠΡΦ-4 part B): how long this browser delays the sound on its way
  // out, and on orOS USB the system's Low latency switch. The System
  // extension marks the shell document with data-oros-audio and answers
  // "oros-audio" ({ op: "get" } or { op: "set", on, value }) with
  // "oros-audio-done" (a JSON string); only checked numbers are shown.
  function llDoc() {
    try { var P = window.parent; return P && P !== window && P.document.documentElement.getAttribute("data-oros-audio") === "1" ? P : null; }
    catch (e) { return null; }
  }
  function llAsk(q) {
    var P = llDoc();
    if (!P) return Promise.resolve(null);
    return new Promise(function (ok) {
      var done = false;
      function on(e) {
        if (done) return;
        done = true;
        P.document.removeEventListener("oros-audio-done", on);
        var r = null;
        try { r = JSON.parse(e.detail || "null"); } catch (x) { r = null; }
        ok(r && typeof r === "object" ? r : null);
      }
      P.document.addEventListener("oros-audio-done", on);
      setTimeout(function () { on({ detail: "" }); }, 15000);
      P.document.dispatchEvent(new P.CustomEvent("oros-audio", { detail: JSON.stringify(q) }));
    });
  }
  function llNum(v, max) { return typeof v === "number" && v === Math.floor(v) && v > 0 && v <= max ? v : 0; }
  function latNow() {
    var a = actx, s = a ? (a.baseLatency || 0) + (a.outputLatency || 0) : 0, ms = isFinite(s) && s > 0 ? Math.round(s * 1000) : 0;
    $("lat-now").textContent = ms ? t("ll.now", { n: ms }) : "";
  }
  function llShow(r) {
    var on = $("ll-on"), sel = $("ll-buf"), rate = llNum(r.rate, 768000) || 48000, q = llNum(r.quantum, 8192);
    sel.textContent = "";
    (Array.isArray(r.quantums) ? r.quantums : []).slice(0, 8).forEach(function (n) {
      n = llNum(n, 8192);
      if (!n) return;
      var o = el("option", "", t("ll.ms", { n: n, ms: (n / rate * 1000).toFixed(1) }));
      o.value = String(n);
      sel.appendChild(o);
    });
    if (q) sel.value = String(q);
    on.checked = r.low === true; on.disabled = false; sel.disabled = !on.checked;
    $("ll-msg").textContent = r.error ? t("ll.err") : r.restart ? t("ll.restart") : "";
    $("ll-box").hidden = false;
  }
  function llLoad() {
    $("ll-box").hidden = true;
    latNow();
    llAsk({ op: "get" }).then(function (r) { if (r && r.ok) llShow(r); });
  }
  function llSave() {
    var on = $("ll-on"), sel = $("ll-buf");
    on.disabled = sel.disabled = true;
    llAsk({ op: "set", on: on.checked, value: parseInt(sel.value, 10) || 0 }).then(function (r) {
      if (r && r.ok) llShow(r);
      else { on.disabled = false; sel.disabled = !on.checked; $("ll-msg").textContent = t("ll.err"); }
      setTimeout(latNow, 800);
    });
  }

  // Settings
  function openMore() {
    renderDevices();
    renderIo();
    $("lat-in").value = String(prefs.lat); $("lat-out").textContent = t("ms", { n: prefs.lat });
    llLoad();
    $("cin-in").value = String(prefs.cin); $("punch-in").checked = prefs.punch; $("scrub-in").checked = prefs.scrub;
    $("mvol-in").value = String(prefs.mvol); $("mvol-out").textContent = prefs.mvol + "%";
    var v = vaultApi(), usable = false;
    try { usable = !!(v && v.status().usable); } catch (e) {}
    $("disk-info").textContent = usable ? t("disk.vault") : t("disk.local");
    showDlg("more-dlg");
  }
  function renderDevices() {
    var md = navigator.mediaDevices;
    var outOk = !!(audio() && typeof actx.setSinkId === "function");
    $("out-dev").disabled = !outOk;
    $("out-hint").hidden = outOk;
    if (!md || typeof md.enumerateDevices !== "function") return;
    md.enumerateDevices().then(function (list) {
      fill($("in-dev"), list.filter(function (d) { return d.kind === "audioinput"; }), prefs.inDev);
      fill($("out-dev"), list.filter(function (d) { return d.kind === "audiooutput"; }), prefs.outDev);
    }).catch(function () {});
  }
  function fill(sel, devs, cur) {
    sel.innerHTML = "";
    var o = el("option", "", t("dev.default")); o.value = ""; sel.appendChild(o);
    devs.forEach(function (d, i) {
      if (!d.deviceId || d.deviceId === "default") return;
      var op = el("option", "", d.label || t("dev.n", { n: i + 1 }));
      op.value = d.deviceId;
      sel.appendChild(op);
    });
    sel.value = cur;
    if (sel.value !== cur) sel.value = "";
  }
  function askDeviceNames() {
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) { showToast(t("toast.noRec")); return; }
    md.getUserMedia({ audio: true }).then(function (s) {
      s.getTracks().forEach(function (k) { k.stop(); });
      renderDevices();
    }, function () { showToast(t("toast.noMic")); });
  }

  // Busy overlay (import / saving a take)
  function busy(text) {
    $("busy").hidden = !text;
    $("busy-text").textContent = text || "";
  }

  // ---------- 11. Toasts ----------
  function showToast(text) {
    try {
      var n = (window.parent && window.parent !== window && window.parent.orosNotifs) || null;
      if (n && typeof n.transient === "function" &&
          n.transient({ ns: "studio", title: String(text) })) return;
    } catch (e) {}
    localToast(text, null);
  }
  // Undo toasts stay local (the closure never leaves the frame), 8 s.
  function undoToast(text, onUndo) { localToast(text, onUndo); }

  var toastTimer = null;
  function localToast(text, onUndo) {
    var box = $("toast");
    if (!box) return;
    var host = document.querySelector("dialog[open]") || document.body;
    if (box.parentNode !== host) host.appendChild(box);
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

  function live(msg) {
    var n = $("live");
    if (!n) return;
    n.textContent = "";
    setTimeout(function () { n.textContent = msg; }, 30);
  }

  // ---------- 11c. Actions and keys (STUDIO-DAW R1/R2) ----------
  // Every command a key can run is an action: { id, g group, k default
  // keys, run(e) → false when it did nothing (the key then does what it
  // would do anyway) }. The person can give any action other keys
  // (prefs.keys, this device only) in the action list (?), where every
  // action can also be run by name; their macros (E6) are actions too.
  var clipBoard = null;          // { pid, clips: C.clipboardOf(...), src: { sid: source row } }
  function ACTS() {
    var rk = prefs.rk, sel = function () { return !!selClip; }, pj = function () { return !!proj; };
    var list = [
      { id: "play", g: "tr", k: ["Space"], run: function (e) { if (e && e.target && e.target.tagName === "BUTTON") return false; togglePlay(); } },
      { id: "start", g: "tr", k: ["Home"], run: function () { seek(0); } },
      { id: "end", g: "tr", k: ["End"], when: pj, run: function () { seek(songLen()); } },
      { id: "record", g: "tr", k: [rk ? "Ctrl+R" : "R"], run: function () { startRecording(); } },
      { id: "loop", g: "tr", k: [rk ? "R" : "L"], run: function () { toggleLoop(); } },
      { id: "metro", g: "tr", k: ["K"], run: function () { toggleMetro(); } },
      { id: "cin", g: "tr", k: [], run: function () { prefs.cin = (prefs.cin + 1) % 3; savePrefs(); live(t("rc.cin") + ": " + t("rc.cin" + prefs.cin)); } },
      { id: "punch", g: "tr", k: [], run: function () { prefs.punch = !prefs.punch; savePrefs(); live(t(prefs.punch ? "rc.punchOn" : "rc.punchOff")); } },
      { id: "marker", g: "tr", k: ["M"], when: function () { return !!window.StudioPodcast; }, run: function () { podSoon(function (P) { P.addMarkerHere(); }); } },
      { id: "markNext", g: "tr", k: ["]"], when: pj, run: function () { return navMark(1); } },
      { id: "markPrev", g: "tr", k: ["["], when: pj, run: function () { return navMark(-1); } },
      { id: "undo", g: "ed", k: ["Ctrl+Z"], run: function () { undo(); } },
      { id: "redo", g: "ed", k: ["Ctrl+Shift+Z", "Ctrl+Y"], run: function () { redo(); } },
      { id: "selAll", g: "ed", k: ["Ctrl+A"], when: pj, run: selectAll },
      { id: "copy", g: "ed", k: ["Ctrl+C"], when: sel, run: function () { return copySel(); } },
      { id: "cut", g: "ed", k: ["Ctrl+X"], when: sel, run: function () { if (copySel() === false) return false; delSel(); } },
      { id: "paste", g: "ed", k: ["Ctrl+V"], when: pj, run: function () { return pasteHere(); } },
      { id: "split", g: "ed", k: ["S"], when: pj, run: function () { splitSel(); } },
      { id: "splitRange", g: "ed", k: ["Shift+S"], when: pj, run: function () { splitRange(); } },
      { id: "dup", g: "ed", k: rk ? ["Ctrl+D", "D"] : ["D"], when: sel, run: function () { dupSel(); } },
      { id: "del", g: "ed", k: ["Delete", "Backspace"], when: pj, run: function () { if (selClip) delSel(); else if (!razorDel(false)) return false; } },
      { id: "delAll", g: "ed", k: ["Shift+Delete", "Shift+Backspace"], when: pj, run: function () { if (!razorDel(true)) return false; } },
      { id: "group", g: "ed", k: ["G"], when: sel, run: function () { groupSel(true); } },
      { id: "ungroup", g: "ed", k: ["U"], when: sel, run: function () { groupSel(false); } },
      { id: "glue", g: "ed", k: ["Shift+G"], when: sel, run: function () { glueSel(); } },
      { id: "fadeIn", g: "ed", k: ["F"], when: sel, run: function () { fadeToCursor("fi"); } },
      { id: "fadeOut", g: "ed", k: ["Shift+F"], when: sel, run: function () { fadeToCursor("fo"); } },
      { id: "nudgeL", g: "ed", k: ["ArrowLeft"], when: sel, run: function (e) { return !offArrows(e) && nudgeSel(-1); } },
      { id: "nudgeR", g: "ed", k: ["ArrowRight"], when: sel, run: function (e) { return !offArrows(e) && nudgeSel(1); } },
      { id: "props", g: "cl", k: ["F2"], when: sel, run: function () { openItem(); } },
      { id: "menu", g: "cl", k: ["Shift+F10", "ContextMenu"], when: function () { return sel() || hasTrack(); }, run: function () { return sel() ? clipMenuAtSel() : trackMenuAtSel(); } },   // R7: the track's menu with no clip picked
      { id: "cmute", g: "cl", k: ["Shift+M"], when: sel, run: function () { flagSel("mu"); } },
      { id: "clock", g: "cl", k: ["Shift+L"], when: sel, run: function () { flagSel("lk"); } },
      { id: "reverse", g: "cl", k: ["Shift+R"], when: sel, run: function () { reverseSel(); } },
      { id: "normalize", g: "cl", k: ["Shift+N"], when: sel, run: function () { normalizeSel(); } },
      { id: "pitchUp", g: "cl", k: ["Shift+ArrowUp"], when: sel, run: function () { pitchSel(1); } },
      { id: "pitchDown", g: "cl", k: ["Shift+ArrowDown"], when: sel, run: function () { pitchSel(-1); } },
      { id: "rateUp", g: "cl", k: ["}"], when: sel, run: function () { rateSel(1); } },
      { id: "rateDown", g: "cl", k: ["{"], when: sel, run: function () { rateSel(-1); } },
      { id: "rateReset", g: "cl", k: [], when: sel, run: function () { rateSel(0); } },
      { id: "roll", g: "cl", k: ["E"], when: sel, run: function () { openRoll(selClip); } },
      { id: "smAdd", g: "cl", k: ["W"], when: sel, run: function () { smAddHere(); } },
      { id: "smClear", g: "cl", k: [], when: sel, run: function () { smClearSel(); } },
      { id: "envVol", g: "vw", k: [], run: function () { showEnv("v"); } },
      { id: "envPitch", g: "vw", k: [], run: function () { showEnv("p"); } },
      { id: "envClear", g: "cl", k: [], when: sel, run: function () { envClearSel(); } },
      { id: "renderQueue", g: "vw", k: [], run: function () { openRq(); } },
      { id: "views", g: "vw", k: [], run: function () { openViews(); } },
      { id: "spectral", g: "cl", k: [], when: sel, run: function () { return openSpectral(); } },
      { id: "view1", g: "vw", k: [], run: function () { return viewLoad(0); } },
      { id: "view2", g: "vw", k: [], run: function () { return viewLoad(1); } },
      { id: "view3", g: "vw", k: [], run: function () { return viewLoad(2); } },
      { id: "view4", g: "vw", k: [], run: function () { return viewLoad(3); } },
      { id: "view5", g: "vw", k: [], run: function () { return viewLoad(4); } },
      { id: "viewSave1", g: "vw", k: [], run: function () { viewSave(0); } },
      { id: "viewSave2", g: "vw", k: [], run: function () { viewSave(1); } },
      { id: "viewSave3", g: "vw", k: [], run: function () { viewSave(2); } },
      { id: "viewSave4", g: "vw", k: [], run: function () { viewSave(3); } },
      { id: "viewSave5", g: "vw", k: [], run: function () { viewSave(4); } },
      { id: "tMenu", g: "tk", k: [], when: hasTrack, run: function () { return trackMenuAtSel(); } },
      { id: "freeze", g: "tk", k: [], when: hasTrack, run: function () { var tr = C.find(data, "tracks", selTrack); if (!tr) return false; if (tr.fz) unfreezeTrack(tr.id); else freezeTrack(tr.id); return true; } },
      { id: "perf", g: "vw", k: [], run: function () { openPerf(); } },
      { id: "visualizer", g: "vw", k: [], run: function () { openVisualizer(); } },
      { id: "lite", g: "vw", k: [], when: function () { return !!proj; }, run: function () { return liteNow(); } },
      { id: "rppSave", g: "ed", k: ["Ctrl+S"], when: function () { return !!rppLink(); }, run: function () { return rppSave(); } },
      { id: "rppInfo", g: "ed", when: function () { return !!rppLink(); }, run: function () { return rppInfo(); } },
      { id: "scrub", g: "tr", k: [], run: function () { prefs.scrub = !prefs.scrub; savePrefs(); if ($("scrub-in")) $("scrub-in").checked = prefs.scrub; live(t(prefs.scrub ? "en.scrubOn" : "en.scrubOff")); } },
      { id: "desel", g: "cl", k: ["Escape"], when: sel, run: function () { setSel([]); renderRows(); return false; } },
      { id: "tSolo", g: "tk", k: ["Ctrl+Shift+S"], when: hasTrack, run: function () { trackFlag("solo"); } },
      { id: "tMute", g: "tk", k: ["Ctrl+Shift+M"], when: hasTrack, run: function () { trackFlag("mute"); } },
      { id: "tArm", g: "tk", k: ["Ctrl+Shift+R"], when: hasTrack, run: function () { armTrack(selTrack); } },
      { id: "tDup", g: "tk", k: ["Ctrl+Shift+D"], when: hasTrack, run: function () { dupTrack(selTrack); } },
      { id: "tNext", g: "tk", k: ["ArrowDown"], when: pj, run: function (e) { return !offArrows(e) && trackStep(1); } },
      { id: "tPrev", g: "tk", k: ["ArrowUp"], when: pj, run: function (e) { return !offArrows(e) && trackStep(-1); } },
      { id: "tNew", g: "tk", k: [], run: function () { if (addTrack()) { renderAll(); } } },
      { id: "zoomIn", g: "vw", k: ["+", "="], run: function () { setZoom(1); } },
      { id: "zoomOut", g: "vw", k: ["-"], run: function () { setZoom(-1); } },
      { id: "zoomSel", g: "vw", k: ["Z"], when: pj, run: function () { return zoomTo(false); } },
      { id: "zoomFit", g: "vw", k: ["Shift+Z"], when: pj, run: function () { return zoomTo(true); } },
      { id: "snap", g: "vw", k: ["N"], when: pj, run: function () { toggleSnap(); } },
      { id: "mixer", g: "vw", k: ["Ctrl+M"], run: function () { toggleMixer(); } },
      { id: "actions", g: "vw", k: ["?"], run: function () { openActions(); } },
      { id: "rhythms", g: "vw", k: [], run: function () { openRhythms(); } }
    ];
    C.tplList(data, "macro").forEach(function (row) {           // E6 macros, by name
      list.push({ id: "mc:" + row.id, g: "mc", k: [], name: row.n, run: function () { runMacro(row); } });
    });
    return list;
  }
  function hasTrack() { return !!(selTrack && C.find(data, "tracks", selTrack)); }
  // Arrow keys stay with the ruler, the automation points and the lists
  function offArrows(e) { return !!(e && e.target && e.target.closest && e.target.closest("#ruler, input, select, .a-pt, [role=listbox], [role=menu]")); }
  function actName(a) { return a.name || t("ac." + a.id); }
  function keyTab(acts) {
    acts = acts || ACTS();
    return C.keyTable(acts, C.normKeymap(prefs.keys, acts.map(function (a) { return a.id; })));
  }
  function runAction(id, e) {
    var a = ACTS().filter(function (x) { return x.id === id; })[0];
    if (!a || (a.when && !a.when())) return false;
    return a.run(e) !== false;
  }
  // A key on the song: the action it is bound to, if any
  function onActionKey(e) {
    var combo = C.keyCombo(e);
    if (!combo) return;
    var acts = ACTS(), id = keyTab(acts)[combo];
    if (!id) return;
    var a = acts.filter(function (x) { return x.id === id; })[0];
    if (!a || (a.when && !a.when())) return;
    if (a.run(e) !== false) e.preventDefault();
  }

  // -- the actions themselves --
  function selectAll() {
    var ids = projClips().map(function (c) { return c.id; });
    if (!ids.length) return false;
    setSel(ids);
    renderRows();
    live(t("ed.selN", { n: ids.length }));
  }
  function copySel() {
    var list = selClips().filter(Boolean);
    if (!list.length || !proj) return false;
    var src = {};
    list.forEach(function (c) { var s = c.s && sourceOf(c.s); if (s) src[s.id] = s; });
    clipBoard = { pid: proj.id, clips: C.clipboardOf(list, tracks().map(function (x) { return x.id; })), src: src };
    live(t("ac.copied", { n: list.length }));
  }
  function pasteHere() {
    if (!clipBoard || !clipBoard.clips.length) { showToast(t("ac.empty")); return; }
    if (!ensureProject() || !roomFor(clipBoard.clips.length)) return;
    var trs = tracks();
    if (!trs.length) { showToast(t("ac.noTrack")); return; }
    var tid = hasTrack() ? selTrack : trs[0].id, pid = proj.id, at = cursor(), board = clipBoard;
    edit(function () {
      var map = {};
      // another song: the sound files come along as this song's sources (same files on the disk)
      var clips = board.clips.map(function (x) {
        if (!x.s || board.pid === pid) return x;
        if (!map[x.s]) {
          var s0 = board.src[x.s], same = s0 && data.sources.filter(function (s) { return s.p === pid && s.path === s0.path; })[0];
          if (same) map[x.s] = same.id;
          else if (s0) {
            var ns = C.normSource(Object.assign({}, s0, { id: rid("s"), m: 0, p: pid }));
            if (ns) {
              put("sources", ns); map[x.s] = ns.id;
              if (buffers[s0.id]) { buffers[ns.id] = buffers[s0.id]; peakCache[ns.id] = peakCache[s0.id]; state[ns.id] = "ok"; } else loadSource(ns).then(function () { renderLanes(); });
            }
          }
        }
        return map[x.s] ? Object.assign({}, x, { s: map[x.s] }) : null;
      }).filter(Boolean);
      var out = C.pasteClips(clips, at, tid, trs, pid, function () { return rid("c"); }, isInst);
      out.forEach(function (c) { put("clips", c); });
      setSel(out.map(function (c) { return c.id; }));
      if (!out.length) showToast(t("ac.noFit"));
      else live(t("ac.pasted", { n: out.length }));
    });
  }
  function flagSel(f) {
    var list = selClips().filter(Boolean);
    if (!list.length) return;
    var on = !list.every(function (c) { return c[f] === 1; });
    edit(function () { list.forEach(function (c) { var n = Object.assign({}, c); if (on) n[f] = 1; else delete n[f]; put("clips", C.normClip(n)); }); });
    live(t(f === "mu" ? (on ? "ac.muted" : "ac.unmuted") : (on ? "ac.locked" : "ac.unlocked")));
    if (playing && f === "mu") replayIfPlaying();
  }
  function pitchSel(d) {
    var list = unlocked(selClips().filter(Boolean));
    if (!list.length) return;
    edit(function () {
      list.forEach(function (c) {
        var n = Object.assign({}, c);
        if (C.isMidi(c)) n.n = c.n.map(function (q) { return [clamp(q[0] + d, 0, 127), q[1], q[2], q[3]]; });
        else n.st = clamp(Math.round(((c.st || 0) + d) * 1000) / 1000, -24, 24);
        put("clips", C.normClip(n));
      });
    }, burst("ptc"));
    var c0 = C.find(data, "clips", list[0].id);
    live(t("ac.pitchNow", { n: C.isMidi(c0) ? (d > 0 ? "+" + d : String(d)) : String(c0.st || 0) }));
  }
  // a semitone of playrate up or down (the pitch moves with it unless kept), 0: back to 1
  function rateSel(d) {
    var list = unlocked(selClips().filter(function (c) { return c && !C.isMidi(c); }));
    if (!list.length) { showToast(t("ac.audioOnly")); return; }
    edit(function () {
      list.forEach(function (c) {
        var r = d ? clamp(Math.round(C.clipRate(c) * Math.pow(2, d / 12) * 1e6) / 1e6, C.MIN_RATE, C.MAX_RATE) : 1;
        var n = C.normClip(Object.assign({}, c, { r: r })), src = sourceOf(c.s);
        if (n && src) n = C.trimEnd(n, C.clipEnd(n), C.warpDur(n, src.dur));
        if (n) put("clips", n);
      });
    }, burst("rate"));
    live(t("ac.rateNow", { n: numTxt(C.clipRate(C.find(data, "clips", list[0].id)), 3) }));
  }
  // R4: stretch markers: W adds one at the cursor in the selected audio clips
  function smAddHere() {
    var pos = cursor(), list = unlocked(selClips().filter(function (c) { return c && !C.isMidi(c) && pos > c.at + 0.01 && pos < C.clipEnd(c) - 0.01; }));
    if (!list.length) { showToast(t("sm.none")); return; }
    edit(function () { list.forEach(function (c) { var n = C.normClip(Object.assign({}, c, { sm: C.addSm(c, pos - c.at) })); if (n) put("clips", n); }); });
    live(t("sm.added"));
  }
  function smClearSel() {
    var list = unlocked(selClips().filter(function (c) { return c && c.sm; }));
    if (!list.length) return;
    edit(function () { list.forEach(function (c) { var n = Object.assign({}, c); delete n.sm; put("clips", C.normClip(n)); }); });
    live(t("sm.cleared"));
  }
  function smDel(c, i) {
    if (c.lk === 1) { showToast(t("ac.isLocked")); return; }
    var sm = c.sm.filter(function (m, k) { return k !== i; }), n = Object.assign({}, c);
    if (sm.length) n.sm = sm; else delete n.sm;
    edit(function () { put("clips", C.normClip(n)); });
    live(t("sm.removed"));
  }
  // R5: take envelopes
  function showEnv(k) {
    prefs.tenv = prefs.tenv === k ? "" : k;
    savePrefs(); renderRows(); renderClipbar();
    live(t(prefs.tenv === "v" ? "en.showV" : prefs.tenv === "p" ? "en.showP" : "en.hide"));
  }
  function envNewAt(d, e) {
    var c = d.orig, k = envKey(), x = Math.max(0, Math.min(c.len, secAt(e.clientX) - c.at)), q = C.clipQ(c, x);
    var v = C.envV(prefs.tenv, (e.clientY - d.rect.top) / Math.max(1, d.rect.h)), env = (c[k] || []).concat([[q, v]]);
    var o = {}; o[k] = env;
    var n = C.normClip(Object.assign({}, c, o));
    if (!n || !n[k]) return;
    put("clips", n);
    d.orig = n; d.all = {}; d.all[n.id] = n; d.moved = true;
    d.evI = n[k].reduce(function (best, m, i) { return Math.abs(m[0] - q) < Math.abs(n[k][best][0] - q) ? i : best; }, 0);
    renderLanesFast();
  }
  function envMoved(o, d, e) {
    var k = envKey(), env = (o[k] || []).map(function (m) { return m.slice(); }), m = env[d.evI];
    if (!m) return null;
    var lo = d.evI > 0 ? env[d.evI - 1][0] + 0.002 : C.clipQ(o, 0), hi = d.evI + 1 < env.length ? env[d.evI + 1][0] - 0.002 : C.clipQ(o, o.len);
    m[0] = Math.max(lo, Math.min(hi, C.clipQ(o, secAt(e.clientX) - o.at)));
    m[1] = C.envV(prefs.tenv, (e.clientY - d.rect.top) / Math.max(1, d.rect.h));
    var x = {}; x[k] = env;
    return C.normClip(Object.assign({}, o, x));
  }
  function envDel(c, i) {
    if (c.lk === 1) { showToast(t("ac.isLocked")); return; }
    var k = envKey(), n = Object.assign({}, c);
    n[k] = (c[k] || []).filter(function (m, j) { return j !== i; });
    if (!n[k].length) delete n[k];
    edit(function () { put("clips", C.normClip(n)); });
    live(t("en.removed"));
  }
  function envClearSel() {
    var k = envKey(), list = unlocked(selClips().filter(function (c) { return c && c[k]; }));
    if (!prefs.tenv || !list.length) return;
    edit(function () { list.forEach(function (c) { var n = Object.assign({}, c); delete n[k]; put("clips", C.normClip(n)); }); });
    live(t("en.cleared"));
  }
  // R5: scrub, the sound under the ruler while it is dragged (70 ms grains
  // of the clips at the track faders, mute and solo; effects not heard)
  var scrubAt0 = 0;
  function scrubAt(pos) {
    if (playing || recording) return;
    var a = audio(), now = Date.now();
    if (!a || now - scrubAt0 < 45) return;
    scrubAt0 = now;
    resume();
    var trs = tracks(), aud = C.audibleIn(trs, C.routing(trs)), T = a.currentTime + 0.01, L = 0.07, g = a.createGain(), list = [];
    g.gain.setValueAtTime(0, T); g.gain.linearRampToValueAtTime(1, T + 0.006); g.gain.setValueAtTime(1, T + L - 0.008); g.gain.linearRampToValueAtTime(0, T + L);
    g.connect(masterGain);
    trs.forEach(function (tr) {
      if (!aud[tr.id] || isInst(tr)) return;
      var tg = null;
      C.clipsOfTrack(data, tr.id).forEach(function (c) {
        if (C.isMidi(c) || c.at > pos + L || C.clipEnd(c) < pos) return;
        if (!tg) { tg = a.createGain(); tg.gain.value = C.dbToGain(tr.vol || 0); tg.connect(g); }
        scheduleClip(a, c, pos, pos + L, T, tg, list);
      });
    });
    setTimeout(function () { try { g.disconnect(); } catch (e) {} }, 300);
  }
  function unlocked(list) {
    var out = list.filter(function (c) { return c.lk !== 1; });
    if (out.length < list.length) showToast(t("ac.isLocked"));
    return out;
  }
  function trackFlag(f) {
    var tr = C.find(data, "tracks", selTrack);
    if (!tr) return;
    var v = {}; v[f] = !tr[f];
    setTrack(tr.id, v, { live: true });
    live(tr.name + ": " + t(f === "solo" ? "track.solo" : "track.mute") + " " + (v[f] ? t("ac.on") : t("ac.off")));
  }
  function trackStep(d) {
    var trs = tracks(), i = -1;
    trs.forEach(function (x, k) { if (x.id === selTrack) i = k; });
    var j = clamp(i < 0 ? 0 : i + d, 0, trs.length - 1);
    if (!trs.length || j === i) return i >= 0;
    if (selClip) setSel([]);
    selTrack = trs[j].id;
    renderRows();
    var row = document.querySelector('#rows [data-t="' + selTrack + '"]');
    if (row && row.scrollIntoView) row.scrollIntoView({ block: "nearest" });
    live(trs[j].name);
  }
  // A copy of the track right under it: settings, effects and its clips (takes too)
  function dupTrack(tid) {
    var tr = C.find(data, "tracks", tid), trs = tracks();
    if (!tr) return;
    if (trs.length >= C.MAX_TRACKS) { showToast(t("toast.maxTracks", { n: C.MAX_TRACKS })); return; }
    var clips = C.allClipsOfTrack(data, tid);
    if (!roomFor(clips.length)) return;
    var nid = rid("t"), grp = {}, i = trs.indexOf(tr);
    edit(function () {
      trs.slice(i + 1).forEach(function (x) { put("tracks", Object.assign({}, x, { ord: x.ord + 1 })); });
      var copy = C.normTrack(Object.assign(JSON.parse(JSON.stringify(tr)), { id: nid, m: 0, name: t("ac.copyOf", { name: tr.name }).slice(0, C.MAX_NAME), ord: tr.ord + 1, solo: false }));
      if (!copy) return;
      put("tracks", copy);
      clips.forEach(function (c) {
        var n = Object.assign(JSON.parse(JSON.stringify(c)), { id: rid("c"), m: 0, t: nid });
        if (c.grp) { grp[c.grp] = grp[c.grp] || newGroup(); n.grp = grp[c.grp]; }
        n = C.normClip(n);
        if (n) put("clips", n);
      });
      selTrack = nid;
    });
    live(t("ac.tDupDone", { name: tr.name }));
  }
  // ] and [: the next or previous marker, region edge, the start or the song's end
  function navMark(dir) {
    var pts = [0, songLen()];
    (proj.mk || []).forEach(function (m) { if (m && typeof m.at === "number") pts.push(m.at); });
    (proj.rg || []).forEach(function (q) { pts.push(q.a, q.b); });
    var to = C.navPoint(pts, cursor(), dir);
    if (to === null) return false;
    seek(to);
    live(C.fmtTime(to));
  }
  // Z: the time selection (else the selected clips) fills the view; Shift+Z: the whole song
  function zoomTo(all) {
    var a, b, lp = proj.loop;
    if (all) { a = 0; b = Math.max(songLen(), 1); }
    else if (lp && lp.b - lp.a >= C.MIN_LEN) { a = lp.a; b = lp.b; }
    else if (selClip) { a = Infinity; b = 0; selClips().forEach(function (c) { if (c) { a = Math.min(a, c.at); b = Math.max(b, C.clipEnd(c)); } }); }
    else return false;
    var view = $("view"), w = Math.max(100, view.clientWidth - headW() - 24);
    prefs.zoom = C.fitZoom(ZOOMS, a, b, w); savePrefs();
    renderAll();
    view.scrollLeft = Math.max(0, a * zoom() - 12);
  }

  // ASK-AI (Chris 2026-12-21): "Ask the AI to…" first in the clip and
  // track menus, about the picked clips or the track (read_in_app ids)
  function askAiBtn(m, ctx, x, y) {
    var A = window.orosAskAI;
    if (!A || typeof A.on !== "function" || !A.on()) return;
    ctx.doc = proj ? String(proj.name || "") : "";
    var b = el("button", "cx-item");
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.appendChild(el("span", "cx-lbl", A.label()));
    b.addEventListener("click", function () { closeClipMenu(); A.open(ctx, { clientX: x, clientY: y }); });
    m.appendChild(b);
  }
  // -- the clip menu (right-click, long press, Shift+F10) --
  var CX_ITEMS = ["props", "cmute", "clock", "reverse", "normalize", "pitchUp", "pitchDown", "rateUp", "rateDown", "rateReset", "smAdd", "smClear", "envVol", "envPitch", "envClear", "spectral",
                  "split", "dup", "copy", "cut", "paste", "glue", "group", "ungroup", "roll", "del"];
  function clipMenu(x, y) {
    var c = selClip && C.find(data, "clips", selClip);
    if (!c) return false;
    closeClipMenu();
    var acts = ACTS(), tab = keyTab(acts), midi = C.isMidi(c), n = selIds().length, m = el("div", "cx-menu");
    m.id = "cx-menu"; m.setAttribute("role", "menu"); m.setAttribute("aria-label", clipName(c));
    askAiBtn(m, { kind: "clip", label: n > 1 ? "" : clipName(c), ids: selIds().slice() }, x, y);
    CX_ITEMS.forEach(function (id) {
      if (midi && (id === "reverse" || id === "normalize" || /^(rate|sm)/.test(id))) return;
      if (id === "smClear" && !selClips().some(function (x) { return x && x.sm; })) return;
      if (midi && (/^env/.test(id) || id === "spectral")) return;
      if (id === "envClear" && !(prefs.tenv && selClips().some(function (x) { return x && x[envKey()]; }))) return;
      if (!midi && id === "roll") return;
      if (id === "glue" && n < 2) return;
      if (id === "paste" && !(clipBoard && clipBoard.clips.length)) return;
      var a = acts.filter(function (q) { return q.id === id; })[0];
      if (!a) return;
      var on = (id === "cmute" && c.mu === 1) || (id === "clock" && c.lk === 1);
      var b = el("button", "cx-item" + (id === "del" ? " danger" : ""));
      b.type = "button";
      b.setAttribute("role", on || id === "cmute" || id === "clock" ? "menuitemcheckbox" : "menuitem");
      if (id === "cmute" || id === "clock") b.setAttribute("aria-checked", on ? "true" : "false");
      b.appendChild(el("span", "cx-lbl", (on ? "✓ " : "") + actName(a)));
      var keys = C.keysOfAction(tab, id);
      if (keys.length) b.appendChild(el("span", "cx-key", keyTxt(keys[0])));
      b.addEventListener("click", function () { closeClipMenu(); runAction(id, null); });
      m.appendChild(b);
    });
    document.body.appendChild(m);
    var W = window.innerWidth, H = window.innerHeight, r = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x, W - r.width - 4)) + "px";
    m.style.top = Math.max(4, Math.min(y, H - r.height - 4)) + "px";
    var first = m.querySelector("button");
    if (first) first.focus();
    m.addEventListener("keydown", function (e) {
      var items = [].slice.call(m.querySelectorAll("button")), i = items.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeClipMenu(true); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length].focus(); }
      else if (e.key === "Home" || e.key === "End") { e.preventDefault(); e.stopPropagation(); items[e.key === "Home" ? 0 : items.length - 1].focus(); }
      else if (e.key === "Tab") { closeClipMenu(); }
    });
    return true;
  }
  function clipMenuAtSel() {
    var cEl = document.querySelector('#rows .clip[data-c="' + selClip + '"]');
    if (!cEl) return false;
    var r = cEl.getBoundingClientRect();
    return clipMenu(Math.max(r.left, 0) + 8, r.top + Math.min(r.height, 24));
  }
  // R7: the track menu (right-click or a long press on a track's head, Shift+F10 there)
  function trackMenu(tid, x, y) {
    var tr = C.find(data, "tracks", tid);
    if (!tr) return false;
    closeClipMenu();
    selTrack = tid;
    var acts = ACTS(), tab = keyTab(acts), m = el("div", "cx-menu trm-menu");
    m.id = "cx-menu"; m.setAttribute("role", "menu"); m.setAttribute("aria-label", trLabel(tr));
    var item = function (label, key, run, cls, checked) {
      var b = el("button", "cx-item" + (cls ? " " + cls : ""));
      b.type = "button";
      b.setAttribute("role", checked == null ? "menuitem" : "menuitemcheckbox");
      if (checked != null) b.setAttribute("aria-checked", checked ? "true" : "false");
      b.appendChild(el("span", "cx-lbl", (checked ? "✓ " : "") + label));
      if (key) b.appendChild(el("span", "cx-key", keyTxt(key)));
      b.addEventListener("click", function () { closeClipMenu(); run(); });
      m.appendChild(b);
    };
    var act = function (id, checked) {
      var a = acts.filter(function (q) { return q.id === id; })[0];
      if (a) item(actName(a), C.keysOfAction(tab, id)[0], function () { runAction(id, null); }, "", checked);
    };
    askAiBtn(m, { kind: "track", label: trLabel(tr), ids: [tid] }, x, y);
    item(t("trm.props"), "", function () { openTrack(tid); });
    act("tSolo", !!tr.solo); act("tMute", !!tr.mute); act("tArm", prefs.arm === tid); act("tDup");
    var sw = el("div", "trm-swatches");
    sw.setAttribute("role", "group"); sw.setAttribute("aria-label", t("sec.color"));
    C.COLORS.forEach(function (c, i) {
      var b = el("button", "swatch" + (!tr.rgb && tr.color === c ? " on" : ""));
      b.type = "button"; b.style.background = c; b.setAttribute("role", "menuitemradio");
      b.setAttribute("aria-checked", !tr.rgb && tr.color === c ? "true" : "false");
      setLabel(b, t("sec.color") + " " + (i + 1));
      b.addEventListener("click", function () { closeClipMenu(); setTrack(tid, { color: c, rgb: undefined }); });
      sw.appendChild(b);
    });
    m.appendChild(sw);
    item(t("trm.custom"), "", function () { pickRgb(tid); });
    if (tr.bus === 1) item(t("trm.shades"), "", function () { folderShades(tid); });
    if (tr.fz) {                                                           // FRZ-1
      if (!fzBuf(tr) && fzBufs[tr.fz.path] !== undefined) item(t("fz.again"), "", function () { freezeTrack(tid); });
      item(t("fz.unfreeze"), "", function () { unfreezeTrack(tid); });
    } else if (!C.freezeBlock(tracks(), tr, clipsOf(tid))) item(t("fz.freeze"), "", function () { freezeTrack(tid); });
    if (isInst(tr) && tr.bus !== 1) item(t("th.btn"), "", function () { openCheck(tid); });          // TH-2
    if (isInst(tr) && tr.bus !== 1) item(t("sc.btn"), "", function () { openScore(tid); });          // NOTE-1
    item(t("trm.del"), "", function () { deleteTrack(tid); }, "danger");
    document.body.appendChild(m);
    placeMenu(m, x, y);
    return true;
  }
  function trackMenuAtSel() {
    var h = selTrack && document.querySelector('#rows .row.track[data-t="' + selTrack + '"] .head');
    if (!h) return false;
    var r = h.getBoundingClientRect();
    return trackMenu(selTrack, r.left + 8, r.top + 24);
  }
  function placeMenu(m, x, y) {
    var W = window.innerWidth, H = window.innerHeight, r = m.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(x, W - r.width - 4)) + "px";
    m.style.top = Math.max(4, Math.min(y, H - r.height - 4)) + "px";
    var first = m.querySelector("button");
    if (first) first.focus();
    m.addEventListener("keydown", function (e) {
      var items = [].slice.call(m.querySelectorAll("button")), i = items.indexOf(document.activeElement);
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeClipMenu(true); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault(); e.stopPropagation();
        items[(i + (e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length].focus();
      }
      else if (e.key === "Home" || e.key === "End") { e.preventDefault(); e.stopPropagation(); items[e.key === "Home" ? 0 : items.length - 1].focus(); }
      else if (e.key === "Tab") { closeClipMenu(); }
    });
  }
  // an exact colour from the system's colour picker
  function pickRgb(tid) {
    var tr = C.find(data, "tracks", tid), inp = $("track-rgb-any");
    if (!tr) return;
    inp.value = tr.rgb || tr.color;
    inp.onchange = function () { if (/^#[0-9a-f]{6}$/i.test(inp.value)) setTrack(tid, { rgb: inp.value.toLowerCase() }); };
    try { if (inp.showPicker) inp.showPicker(); else inp.click(); } catch (e) { inp.click(); }
  }
  // a folder's tracks in shades of its colour
  function folderShades(tid) {
    var tr = C.find(data, "tracks", tid), trs = tracks(), rt = C.routing(trs);
    if (!tr) return;
    var kids = trs.filter(function (x) { for (var p = rt.par[x.id]; p; p = rt.par[p]) if (p === tid) return true; return false; });
    if (!kids.length) { showToast(t("trm.noKids")); return; }
    var sh = C.shades(tr.rgb || tr.color, kids.length);
    edit(function () { kids.forEach(function (k, i) { put("tracks", Object.assign({}, k, { rgb: sh[i] })); }); });
    live(t("trm.shaded", { n: kids.length }));
  }
  // ---------- R8: spectral editing ----------
  // The picked audio clip's file as a picture (time across, a log
  // frequency scale up); drag a rectangle, choose a gain, Apply: the part
  // of the sound inside turns up or down. Edits are on the file's time.
  var spx = null;                 // { id, pa, pb, pic, sel {a,b,lo,hi}, drag }
  function spxClip() { return spx && C.find(data, "clips", spx.id); }
  function openSpectral() {
    var c = selClip && C.find(data, "clips", selClip);
    if (!c || C.isMidi(c)) { showToast(t("ac.audioOnly")); return false; }
    if (!buffers[c.s]) { showToast(t("toast.missing")); return false; }
    var r = C.clipRate(c), b = buffers[c.s];
    var pa = Math.max(0, C.warpMap(c.sm, c.off)), pb = Math.min(b.duration, C.warpMap(c.sm, c.off + c.len * r));
    if (pb - pa < 0.05) { showToast(t("export.empty")); return false; }
    spx = { id: c.id, pa: pa, pb: pb, pic: null, sel: null, drag: null };
    $("spx-title").textContent = t("spx.title") + " · " + clipName(c);
    $("spx-g").value = "-12"; $("spx-g-out").textContent = dbTxt(-12);
    $("spx-status").textContent = t("spx.busy");
    showDlg("spx-dlg");
    lazyScript("spectral.js", "StudioSpectral").then(function () { return ensureSpectral(); }).then(function () { spxPicture(); spxList(); }, function () { $("spx-status").textContent = t("toast.noAudio"); });
    return true;
  }
  function spxPicture() {
    var c = spxClip(), SP = window.StudioSpectral, cv = $("spx-cv");
    if (!c || !SP) return;
    var W = Math.max(240, Math.min(900, cv.clientWidth || 600)), H = 240, buf = srcBuf(c);
    cv.width = W; cv.height = H;
    var x = buf.getChannelData(0);
    if (buf.numberOfChannels > 1) { var y2 = buf.getChannelData(1), mix = new Float32Array(x.length); for (var i = 0; i < x.length; i++) mix[i] = (x[i] + y2[i]) / 2; x = mix; }
    spx.pic = SP.picture(x, buf.sampleRate, spx.pa, spx.pb, W, H);
    spxDraw();
    $("spx-status").textContent = t("spx.how");
  }
  function spxDraw() {
    var cv = $("spx-cv"), g = cv.getContext("2d"), p = spx && spx.pic, c = spxClip(), SP = window.StudioSpectral;
    if (!p || !c) return;
    var img = g.createImageData(p.cols, p.rows), d = img.data;
    for (var i = 0; i < p.cols * p.rows; i++) {
      var v = Math.max(0, Math.min(1, (p.db[i] + 100) / 90)), o = i * 4;      // -100..-10 dBFS
      d[o] = Math.round(255 * Math.min(1, v * 1.6)); d[o + 1] = Math.round(255 * Math.max(0, v * 1.4 - 0.4)); d[o + 2] = Math.round(255 * Math.max(0, 0.5 - Math.abs(v - 0.35)) * 1.6); d[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    var X = function (s) { return (s - spx.pa) / (spx.pb - spx.pa) * p.cols; }, rect = function (e, col, dash) {
      var x0 = X(e.a), x1 = X(e.b), y0 = SP.freqRow(p, e.hi), y1 = SP.freqRow(p, e.lo);
      g.setLineDash(dash ? [4, 3] : []); g.strokeStyle = col; g.lineWidth = 1.5; g.strokeRect(x0 + 0.5, y0 + 0.5, x1 - x0, y1 - y0);
      return [x0, y0];
    };
    g.font = "12px sans-serif";
    (c.sp || []).forEach(function (e) { var at = rect(e, "#8ff0a4", false); g.fillStyle = "#8ff0a4"; g.fillText((e.g > 0 ? "+" : "") + e.g + " dB", at[0] + 3, at[1] + 13); });
    if (spx.sel) rect(spx.sel, "#ffffff", true);
    g.setLineDash([]);
    $("spx-add").disabled = !spx.sel;
  }
  function spxAt(e) {
    var cv = $("spx-cv"), r = cv.getBoundingClientRect(), p = spx.pic, SP = window.StudioSpectral;
    var fx = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), fy = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
    return { t: spx.pa + fx * (spx.pb - spx.pa), f: SP.rowFreq(p, fy * p.rows) };
  }
  function wireSpectralCanvas() {
    var cv = $("spx-cv");
    cv.addEventListener("pointerdown", function (e) {
      if (!spx || !spx.pic) return;
      e.preventDefault();
      spx.drag = spxAt(e);
      try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    });
    cv.addEventListener("pointermove", function (e) {
      if (!spx || !spx.drag) return;
      var q = spxAt(e), d = spx.drag;
      spx.sel = { a: Math.min(d.t, q.t), b: Math.max(d.t, q.t), lo: Math.min(d.f, q.f), hi: Math.max(d.f, q.f) };
      spxDraw();
    });
    cv.addEventListener("pointerup", function () { if (spx) spx.drag = null; });
    cv.addEventListener("keydown", function (e) {        // the keyboard: the whole clip, the band an octave at a time
      if (!spx || !spx.pic) return;
      var s0 = spx.sel || { a: spx.pa, b: spx.pb, lo: 200, hi: 400 };
      var k = { ArrowUp: [2, 2], ArrowDown: [0.5, 0.5], ArrowRight: [1, 2], ArrowLeft: [1, 0.5] }[e.key];
      if (!k) return;
      e.preventDefault(); e.stopPropagation();
      spx.sel = { a: s0.a, b: s0.b, lo: Math.max(20, s0.lo * k[0]), hi: Math.min(24000, Math.max(s0.lo * k[0] * 1.2, s0.hi * k[1])) };
      spxDraw();
      live(t("spx.band", { lo: Math.round(spx.sel.lo), hi: Math.round(spx.sel.hi) }));
    });
  }
  function spxAdd() {
    var c = spxClip();
    if (!c || !spx.sel) return;
    if (c.lk === 1) { showToast(t("ac.isLocked")); return; }
    var e = { a: spx.sel.a, b: spx.sel.b, lo: spx.sel.lo, hi: spx.sel.hi, g: +$("spx-g").value };
    if (!e.g) { showToast(t("spx.zero")); return; }
    if ((c.sp || []).length >= C.MAX_SP) { showToast(t("spx.full", { n: C.MAX_SP })); return; }
    var n = C.normClip(Object.assign({}, c, { sp: (c.sp || []).concat([e]) }));
    if (!n || !n.sp || n.sp.length === (c.sp || []).length) { showToast(t("spx.small")); return; }
    edit(function () { put("clips", n); });
    spx.sel = null;
    spxApplied();
  }
  function spxDel(i) {
    var c = spxClip();
    if (!c || !c.sp) return;
    if (c.lk === 1) { showToast(t("ac.isLocked")); return; }
    var n = Object.assign({}, c, { sp: c.sp.filter(function (e, j) { return j !== i; }) });
    if (!n.sp.length) delete n.sp;
    edit(function () { put("clips", C.normClip(n)); });
    spxApplied();
  }
  function spxApplied() {
    $("spx-status").textContent = t("spx.busy");
    ensureSpectral().then(function () { spxPicture(); spxList(); replayIfPlaying(); live(t("spx.done")); });
  }
  function spxList() {
    var ul = $("spx-list"), c = spxClip();
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    ((c && c.sp) || []).forEach(function (e, i) {
      var li = el("li", "spx-item"), x = el("button", "chip small", t("rq.remove"));
      li.appendChild(el("span", "", t("spx.item", { a: C.fmtTime(e.a), b: C.fmtTime(e.b), lo: e.lo, hi: e.hi, g: (e.g > 0 ? "+" : "") + e.g })));
      x.type = "button"; x.addEventListener("click", function () { spxDel(i); });
      li.appendChild(x); ul.appendChild(li);
    });
    $("spx-none").hidden = !!(c && c.sp && c.sp.length);
  }
  // ---------- R7: views (REAPER's screensets) ----------
  function viewNow(i) {
    var view = $("view"), old = prefs.views[i];
    return { n: old ? old.n : "", z: zoom(), x: Math.max(0, (view.scrollLeft) / zoom()), y: view.scrollTop,
             k: !$("keys").hidden, m: !!(Mixer && Mixer.isOpen()), f: !!(FxB && FxB.isOpen()), l: !$("loops").hidden, e: prefs.tenv };
  }
  function viewSave(i) {
    prefs.views[i] = viewNow(i);
    prefs.views = C.normViews(prefs.views); savePrefs();
    live(t("vw.saved", { n: i + 1 }));
    if ($("vw-dlg").open) renderViews();
  }
  function viewLoad(i) {
    var v = prefs.views[i];
    if (!v) { showToast(t("vw.empty", { n: i + 1 })); return false; }
    if (ZOOMS.indexOf(v.z) >= 0) prefs.zoom = v.z;
    prefs.tenv = v.e; savePrefs();
    if ($("keys").hidden === v.k) $("keys-btn").click();
    if ($("loops").hidden === v.l) $("loops-btn").click();
    if (!!(Mixer && Mixer.isOpen()) !== v.m) toggleMixer();
    if (!!(FxB && FxB.isOpen()) !== v.f) toggleFxBrowser();
    renderAll();
    var view = $("view");
    view.scrollLeft = v.x * zoom(); view.scrollTop = v.y;
    live(t("vw.opened", { name: v.n || t("vw.slot", { n: i + 1 }) }));
    return true;
  }
  function openViews() { renderViews(); showDlg("vw-dlg"); }

  // VIS-1 (Π21, Chris 2026-12-22): the visualizer (../audioviz.js,
  // loaded on first use with this app's ?v=) reads the master output
  // through an AnalyserNode of its own after the master tap: it only
  // listens, the mix and the export are unchanged. Closed = unhooked.
  var vzWin = null, vzAn = null, vzWait = null;
  function vizKit() {
    if (window.OrosAudioViz) return Promise.resolve(window.OrosAudioViz);
    if (vzWait) return vzWait;
    var ver = (document.querySelector('script[src*="studio.js"]') || {}).src || "";
    var q = (ver.match(/\?v=[^"&]+/) || [""])[0];
    vzWait = new Promise(function (resolve) {
      var sc = document.createElement("script");
      sc.src = "../audioviz.js" + q;
      sc.onload = function () { resolve(window.OrosAudioViz || null); };
      sc.onerror = function () { vzWait = null; sc.remove(); resolve(null); };
      document.head.appendChild(sc);
    });
    return vzWait;
  }
  function vizUnhook() {
    if (vzAn) { try { analyser.disconnect(vzAn); } catch (e) {} vzAn = null; }
  }
  function openVisualizer() {
    if (vzWin) return;
    var a = audio();
    if (!a || !analyser) { showToast(t("toast.noAudio")); return; }
    vizKit().then(function (V) {
      if (!V || vzWin) return;
      try {
        vzAn = a.createAnalyser();
        vzAn.fftSize = 2048;
        vzAn.smoothingTimeConstant = 0.5;
        analyser.connect(vzAn);
      } catch (e) { vzAn = null; }
      vzWin = V.open({
        lang: LANG,
        source: V.fromAnalyser(vzAn, function () { return !!playing && a.state === "running"; }),
        playing: function () { return !!playing; },
        toggle: function () { togglePlay(); },
        title: function () { return proj ? (proj.name || t("proj.untitled")) : t("app.name"); },
        sub: function () { return t("ac.visualizer"); },
        onClose: function () { vzWin = null; vizUnhook(); try { $("vz-btn").focus(); } catch (e) {} }
      });
    });
  }
  // ---------- PERF-1: the performance meter (like REAPER's) ----------
  // While open, every live chain times its blocks (fxchain.worklet.js
  // 1.4.0) and reports 4 times a second; the browser's playbackStats (or,
  // without them, the audio clock's drift) counts the dropouts. Closed,
  // nothing is measured.
  var pf = null;
  function openPerf() {
    var d = $("pf-dlg");
    if (!pf) {
      pf = { keys: {}, timer: 0, drops0: null, drift: { n: 0, last: null } };
      perfHub();
      pf.timer = setInterval(renderPerf, 250);
    }
    perfReset();
    if (!d.open) { if (d.show) d.show(); else d.setAttribute("open", ""); }
    renderPerf();
  }
  function closePerf() {
    if (!pf) return;
    clearInterval(pf.timer);
    pf = null;
    perfHub();                                       // LITE-1: the watch may still listen
    var d = $("pf-dlg");
    if (d.open) { if (d.close) d.close(); else d.removeAttribute("open"); }
  }
  function perfStats() { var a = actx, s = a && (a.playbackStats || a.playoutStats); return s && typeof s === "object" ? s : null; }
  function perfReset() {
    if (!pf) return;
    pf.keys = {}; pf.worst = 0; pf.drift = { n: 0, last: null };
    var s = perfStats();
    pf.drops0 = s && typeof s.underrunEvents === "number" ? s.underrunEvents : null;
  }
  // the audio clock against the page's: a jump of 20 ms or more while playing counts as one dropout (an estimate)
  function perfDrift() {
    var a = actx, d = pf.drift;
    if (!a || !playing || a.state !== "running") { d.last = null; return; }
    var now = { c: a.currentTime, p: performance.now() / 1000 };
    if (d.last && (now.p - d.last.p) - (now.c - d.last.c) > 0.02) d.n++;
    d.last = now;
  }
  function audioBytes() {
    var n = 0, seen = [];
    var add = function (b) { if (b && b.length && seen.indexOf(b) < 0) { seen.push(b); n += b.length * b.numberOfChannels * 4; } };
    Object.keys(buffers).forEach(function (k) { add(buffers[k]); });
    Object.keys(stretched).forEach(function (k) { add(stretched[k] && stretched[k].buf); });
    Object.keys(fzBufs).forEach(function (k) { if (fzBufs[k] !== "err") add(fzBufs[k]); });
    Object.keys(lite).forEach(function (k) { n += lite[k].bytes; });                    // LITE-1, PHONE-2: 16-bit pieces
    return n;
  }
  function renderPerf() {
    if (!pf) return;
    perfDrift();
    var now = Date.now(), per = {}, total = 0, worst = 0, budget = 128000 / ((actx && actx.sampleRate) || 48000);
    Object.keys(pf.keys).forEach(function (k) {
      var x = pf.keys[k];
      if (now - x.at > 1500) return;                 // a chain that stopped playing
      var m = x.m, load = m.n ? m.sum / (m.n * m.budget) * 100 : 0;
      budget = m.budget;
      var tid = k.charAt(0) === "k" ? (C.find(data, "clips", k.slice(1)) || {}).t || "" : k;   // take effects count for their track
      per[tid] = per[tid] || { load: 0, max: 0 };
      per[tid].load += load; per[tid].max = Math.max(per[tid].max, m.max);
      total += load; worst = Math.max(worst, m.max);
    });
    pf.worst = Math.max(pf.worst || 0, worst);
    var s = perfStats(), drops = s && typeof s.underrunEvents === "number" ? String(s.underrunEvents - (pf.drops0 || 0)) : pf.drift.n + " (" + t("pf.est") + ")";
    var lat = actx ? Math.round(((actx.baseLatency || 0) + (actx.outputLatency || 0)) * 1000) + " ms" : "–";
    var heap = performance.memory && performance.memory.usedJSHeapSize ? " · " + t("pf.heap", { n: Math.round(performance.memory.usedJSHeapSize / 1048576) }) : "";
    var any = Object.keys(per).length > 0;
    $("pf-load").textContent = any ? total.toFixed(1) + " %" : "–";
    $("pf-bar").style.width = Math.min(100, total) + "%";
    $("pf-bar").className = "pf-fill" + (total > 70 ? " hot" : total > 40 ? " warm" : "");
    $("pf-worst").textContent = any || pf.worst ? t("pf.ms", { n: pf.worst, b: budget.toFixed(2) }) : "–";
    $("pf-drops").textContent = drops;
    $("pf-lat").textContent = lat;
    $("pf-mem").textContent = t("pf.audio", { n: Math.round(audioBytes() / 1048576) }) + heap;
    $("pf-idle").hidden = any;
    $("pf-live").hidden = !Object.keys(lite).some(function (k) { return lite[k].pid === (proj && proj.id); });
    var body = $("pf-rows");
    while (body.firstChild) body.removeChild(body.firstChild);
    tracks().forEach(function (tr) {
      var x = per[tr.id], row = el("tr");
      if (!x && !tr.fz && !liteBuf(tr)) return;
      row.appendChild(el("td", "pf-name", trLabel(tr)));
      row.appendChild(el("td", "pf-num", x ? x.load.toFixed(1) + " %" : "–"));
      var cell = el("td", "pf-act"), why = C.freezeBlock(tracks(), tr, clipsOf(tr.id));
      if (tr.fz || !why) {
        var b = el("button", "chip small", t(tr.fz ? "fz.unfreeze" : "fz.freeze"));
        b.type = "button";
        b.setAttribute("aria-label", t(tr.fz ? "fz.unfreeze" : "fz.freeze") + " " + trLabel(tr));
        b.addEventListener("click", function () { if (tr.fz) unfreezeTrack(tr.id); else freezeTrack(tr.id); });
        cell.appendChild(b);
      }
      if (tr.fz) cell.appendChild(el("span", "pf-badge", t(fzBuf(tr) ? "fz.badge" : "fz.stale")));
      else if (liteBuf(tr)) cell.appendChild(el("span", "pf-badge", t("lite.badge")));       // LITE-1
      row.appendChild(cell);
      body.appendChild(row);
    });
  }
  function renderViews() {
    var ul = $("vw-list");
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    prefs.views.forEach(function (v, i) {
      var li = el("li", "vw-item"), nm = el("input", "vw-name"), sv = el("button", "chip small", t("vw.save")), op = el("button", "chip small primary", t("vw.open"));
      nm.type = "text"; nm.maxLength = 40; nm.value = v ? v.n : ""; nm.placeholder = t("vw.slot", { n: i + 1 });
      nm.setAttribute("aria-label", t("vw.name", { n: i + 1 }));
      nm.addEventListener("change", function () { if (prefs.views[i]) { prefs.views[i].n = C.clipLine(nm.value, 40); savePrefs(); } });
      sv.type = "button"; op.type = "button"; op.disabled = !v;
      sv.setAttribute("aria-label", t("vw.save") + " " + (i + 1)); op.setAttribute("aria-label", t("vw.open") + " " + (i + 1));
      sv.addEventListener("click", function () { viewSave(i); if (nm.value) { prefs.views[i].n = C.clipLine(nm.value, 40); savePrefs(); } });
      op.addEventListener("click", function () { hideDlg("vw-dlg"); viewLoad(i); });
      li.appendChild(el("span", "vw-num", String(i + 1))); li.appendChild(nm); li.appendChild(sv); li.appendChild(op);
      ul.appendChild(li);
    });
  }
  function closeClipMenu(back) {
    var m = $("cx-menu");
    if (!m) return;
    m.remove();
    if (back) { var cEl = document.querySelector('#rows .clip[data-c="' + selClip + '"]'); if (cEl) cEl.focus(); }
  }
  // "Ctrl+Shift+S" as the person reads it (⌘ on a Mac)
  function keyTxt(k) {
    var mac = /Mac|iP(hone|ad|od)/.test(navigator.platform || "");
    return k.replace(/^Ctrl\+/, mac ? "⌘" : "Ctrl+").replace("Arrow", "").replace("Space", t("ac.space"));
  }

  // -- the action list: every action by name, run or given other keys --
  var actCap = "";               // the action whose new key is being pressed
  function openActions() {
    actCap = "";
    $("act-q").value = "";
    renderActions();
    showDlg("act-dlg");
    $("act-q").focus();
  }
  function renderActions() {
    var acts = ACTS(), tab = keyTab(acts), own = C.normKeymap(prefs.keys, acts.map(function (a) { return a.id; }));
    var q = $("act-q").value.trim().toLowerCase(), ul = $("act-list");
    ul.innerHTML = "";
    var shown = acts.filter(function (a) {
      if (!q) return true;
      return (actName(a) + " " + t("ac.g." + a.g) + " " + C.keysOfAction(tab, a.id).join(" ")).toLowerCase().indexOf(q) >= 0;
    });
    shown.forEach(function (a) {
      var li = el("li", "act-row" + (actCap === a.id ? " cap" : "")), keys = C.keysOfAction(tab, a.id), ok = !a.when || a.when();
      var run = el("button", "act-run");
      run.type = "button";
      run.appendChild(el("span", "act-name", actName(a)));
      run.appendChild(el("span", "act-grp", t("ac.g." + a.g)));
      run.disabled = !ok;
      run.addEventListener("click", function () { hideDlg("act-dlg"); runAction(a.id, null); });
      li.appendChild(run);
      var kb = el("button", "chip act-key" + (Object.prototype.hasOwnProperty.call(own, a.id) ? " own" : ""),
                  actCap === a.id ? t("ac.press") : (keys.length ? keys.map(keyTxt).join(" · ") : t("ac.noKey")));
      kb.type = "button";
      kb.setAttribute("aria-label", t("ac.setKey", { name: actName(a) }));
      kb.addEventListener("click", function () { actCap = actCap === a.id ? "" : a.id; renderActions(); var b = ul.querySelector(".act-row.cap .act-key"); if (b) b.focus(); });
      li.appendChild(kb);
      if (Object.prototype.hasOwnProperty.call(own, a.id)) {
        var rs = el("button", "icon-btn small act-undo", "↺");
        rs.type = "button"; rs.title = t("ac.defKey"); rs.setAttribute("aria-label", t("ac.defKey") + ": " + actName(a));
        rs.addEventListener("click", function () { var m = Object.assign({}, prefs.keys); delete m[a.id]; prefs.keys = m; savePrefs(); renderActions(); });
        li.appendChild(rs);
      }
      ul.appendChild(li);
    });
    $("act-none").hidden = shown.length > 0;
  }
  function setActionKey(id, combo) {
    var acts = ACTS(), m = Object.assign({}, prefs.keys), tab = keyTab(acts), was = tab[combo];
    if (combo && was && was !== id) m[was] = "";            // the key leaves the action it ran before
    m[id] = combo;
    prefs.keys = C.normKeymap(m, acts.map(function (a) { return a.id; }));
    savePrefs();
    actCap = "";
    renderActions();
    var a = acts.filter(function (x) { return x.id === id; })[0], w = acts.filter(function (x) { return x.id === was; })[0];
    live(combo ? (w && was !== id ? t("ac.keyMoved", { key: keyTxt(combo), name: actName(a), was: actName(w) }) : t("ac.keySet", { key: keyTxt(combo), name: actName(a) })) : t("ac.keyNone", { name: actName(a) }));
  }
  function wireActions() {
    $("act-q").addEventListener("input", renderActions);
    $("act-q").addEventListener("keydown", function (e) {
      if (e.key !== "Enter") return;
      var b = $("act-list").querySelector(".act-run:not([disabled])");
      if (b) { e.preventDefault(); b.click(); }
    });
    $("act-close").addEventListener("click", function () { actCap = ""; hideDlg("act-dlg"); });
    $("act-reset").addEventListener("click", function () {
      var was = prefs.keys;
      prefs.keys = {}; savePrefs(); renderActions();
      undoToast(t("ac.resetDone"), function () { prefs.keys = was; savePrefs(); if ($("act-dlg").open) renderActions(); });
    });
    $("act-btn").addEventListener("click", openActions);
    // while a key is being set, the next key press is the key (Escape stops, Delete/Backspace clears)
    $("act-dlg").addEventListener("keydown", function (e) {
      if (!actCap) return;
      if (e.key === "Tab") return;
      e.preventDefault(); e.stopPropagation();
      if (e.key === "Escape") { actCap = ""; renderActions(); return; }
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === "Delete" || e.key === "Backspace")) { setActionKey(actCap, ""); return; }
      var combo = C.keyCombo(e);
      if (combo) setActionKey(actCap, combo);
    }, true);
    $("act-dlg").addEventListener("close", function () { actCap = ""; });
    // the clip menu: right-click (or a long press) on a clip, away from the fade handles
    $("rows").addEventListener("contextmenu", function (e) {
      if (e.defaultPrevented) return;
      var hd = e.target.closest && e.target.closest(".row.track > .head");                       // R7: the track menu
      if (hd && !e.target.closest("input, select")) {
        e.preventDefault();
        var tid = hd.parentNode.getAttribute("data-t");
        if (tid !== selTrack) { selTrack = tid; selClip = ""; renderRows(); }
        trackMenu(tid, e.clientX, e.clientY);
        return;
      }
      var cEl = e.target.closest && e.target.closest(".clip:not(.tk)");
      if (!cEl || e.target.closest(".c-fh, .c-fade")) return;
      var c = C.find(data, "clips", cEl.getAttribute("data-c"));
      if (!c) return;
      e.preventDefault();
      if (!isSel(c.id)) { selectClip(c, false); renderRows(); }
      clipMenu(e.clientX, e.clientY);
    });
    document.addEventListener("pointerdown", function (e) { var m = $("cx-menu"); if (m && !m.contains(e.target)) closeClipMenu(); }, true);
    window.addEventListener("blur", function () { closeClipMenu(); });
    $("view").addEventListener("scroll", function () { closeClipMenu(); }, { passive: true });
    $("cmu-btn").addEventListener("click", function () { flagSel("mu"); });
    $("vw-btn").addEventListener("click", openViews);                                    // R7
    $("aj-stop").addEventListener("click", function () { if (aj.ctrl) aj.ctrl.abort(); });          // G-S4
    $("aj-dlg").addEventListener("cancel", function (e) { e.preventDefault(); if (aj.ctrl) aj.ctrl.abort(); });
    $("pf-btn").addEventListener("click", openPerf);                                     // PERF-1
    $("vz-btn").addEventListener("click", function () { openVisualizer(); });              // VIS-1
    $("pf-lite").addEventListener("click", function () { liteNow(); });                 // LITE-1
    $("pf-live").addEventListener("click", liteOff);
    $("lite-go").addEventListener("click", function () { liteRun(liteOffered); });
    $("lite-always").addEventListener("click", function () { prefs.lite = true; savePrefs(); liteRun(liteOffered); });
    $("lite-no").addEventListener("click", liteBarOff);
    $("rt-btn").addEventListener("click", function () { rppSave(); });                  // RT1
    $("rt-no").addEventListener("click", function () { rtAskFn = null; hideDlg("rt-dlg"); });   // RT2
    $("rt-yes").addEventListener("click", function () { var fn = rtAskFn; rtAskFn = null; hideDlg("rt-dlg"); if (fn) fn(); });
    $("rt-dlg").addEventListener("close", function () { rtAskFn = null; });
    window.addEventListener("pagehide", function () { if (rtLock.own) rppLockRelease(); });
    $("pf-close").addEventListener("click", closePerf);
    $("pf-reset").addEventListener("click", perfReset);
    $("pf-dlg").addEventListener("close", closePerf);
    $("vw-close").addEventListener("click", function () { hideDlg("vw-dlg"); });
    $("track-rgb").addEventListener("change", function () {
      var v = $("track-rgb").value;
      if (dlgTrack && /^#[0-9a-f]{6}$/i.test(v)) setTrack(dlgTrack, { rgb: v.toLowerCase() });
      renderTrackDlg();
    });
    $("clk-btn").addEventListener("click", function () { flagSel("lk"); });
  }

  // ---------- 12. Keyboard ----------
  function typing(e) {
    var tg = e.target, tag = tg && tg.tagName;
    return tag === "INPUT" && tg.type !== "checkbox" && tg.type !== "range" || tag === "TEXTAREA" || tag === "SELECT" || (tg && tg.isContentEditable);
  }
  function setZoom(d) {
    var i = ZOOMS.indexOf(zoom()), j = clamp(i + d, 0, ZOOMS.length - 1);
    if (i === j) return;
    var view = $("view"), pos = playing ? position() : playhead;
    var anchor = headW() + pos * zoom() - view.scrollLeft;
    prefs.zoom = ZOOMS[j]; savePrefs();
    renderAll();
    view.scrollLeft = Math.max(0, headW() + pos * zoom() - anchor);
  }
  function toggleLoop() {
    if (!ensureProject()) return;
    var lp = proj.loop;
    if (!(lp.b - lp.a >= C.MIN_LEN)) {                   // no region yet: four bars from the playhead
      var a = barFloor(playhead), l4 = C.barLines(tmap(), a, a + 4 * C.barSec(C.MIN_BPM, 7), 1, 5);
      setProject({ loop: { on: true, a: a, b: l4.length > 4 ? l4[4].t : a + 4 * barAt(a) } });
    } else setProject({ loop: { on: !lp.on, a: lp.a, b: lp.b } });
  }
  function toggleMetro() {
    prefs.metro = !prefs.metro; savePrefs();
    renderTransport();
    if (playing && !recording) replayIfPlaying();
  }
  function wireKeyboard() {
    // Contract B: forward Ctrl+Alt+Shift shortcuts to the shell (capture)
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = null;
      try { p = window.parent; } catch (err) { return; }
      if (!(p && p !== window && p.orosShortcuts &&
            typeof p.orosShortcuts.handle === "function")) return;
      if (p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
    document.addEventListener("keydown", function (e) {
      if (e.target && e.target.closest && e.target.closest("#pr-dlg.dock, #cx-menu")) return;   // the docked piano roll and the clip menu have their own keys
      var dlg = document.querySelector("dialog[open]:not(.dock):not(.float)");      // D7: the tuner floats over the song
      if (dlg && dlg.id === "fx-dlg" && e.key === " " && !e.defaultPrevented && !typing(e) &&
          !(e.target && /^(BUTTON|SELECT|SUMMARY|INPUT)$/.test(e.target.tagName))) { e.preventDefault(); togglePlay(); return; }
      if (e.defaultPrevented || typing(e) || e.altKey || dlg) return;
      onActionKey(e);                               // R1/R2: every key goes through the actions (prefs.keys)
    });
  }

  // ---------- 13. Sync slice + palette ----------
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
    api.registerSlice("studio", sliceGet, sliceSet, STORAGE_KEY, C.mergeStudio);
  }

  function sliceGet() { flush(); return C.mergeStudio(data, data); }   // canonical copy (R26)

  function sliceSet(incoming) {
    if (!incoming || typeof incoming !== "object" || !Array.isArray(incoming.projects)) return;
    var before = JSON.stringify(data);
    window.__orosSyncApi._suppress = true;   // R6: a pull never marks dirty
    try {
      data = C.mergeStudio(incoming, incoming);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
    } finally {
      window.__orosSyncApi._suppress = false;
    }
    if (JSON.stringify(data) === before) return;   // no toast on merge
    keepFxOffline();
    if (drag || rdrag || adrag || recording || (Roll && Roll.busy())) return;   // the gesture finishes on the local copy; the next edit merges
    if (proj) {
      var fresh = C.find(data, "projects", proj.id);
      if (!fresh) { openProject(null); return; }   // deleted elsewhere
      proj = fresh;
    } else if (prefs.cur) {
      var p = C.find(data, "projects", prefs.cur);
      if (p) { openProject(p); return; }
    }
    fixSelection();
    renderAll();
    loadProjectAudio();
    if ($("proj-dlg").open) renderProjects();
    if ($("track-dlg").open) renderTrackDlg();
    FX.render();
    if (Pod) Pod.refresh();
    if (playing && !recording) replayIfPlaying();
  }

  // ---------- 14. Wiring & boot ----------
  function applyI18n() {
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) {
      n.textContent = t(n.getAttribute("data-i18n"));
    });
    [].forEach.call(document.querySelectorAll("[data-i18n-aria]"), function (n) {
      n.setAttribute("aria-label", t(n.getAttribute("data-i18n-aria")));
    });
    [].forEach.call(document.querySelectorAll("[data-i18n-ph]"), function (n) {
      n.setAttribute("placeholder", t(n.getAttribute("data-i18n-ph")));
    });
    document.title = t("app.name") + " · orOS";
    var icons = [["proj-btn", "list", "btn.projects"], ["undo-btn", "undo", "btn.undo"], ["redo-btn", "redo", "btn.redo"],
                 ["import-btn", "import", "btn.import"], ["export-btn", "export", "btn.exportOpen"], ["more-btn", "more", "btn.more"],
                 ["home-btn", "home", "btn.home"], ["stop-btn", "stop", "btn.stop"], ["rec-btn", "rec", "btn.rec"],
                 ["loop-btn", "loop", "btn.loop"], ["zoom-in", "zin", "btn.zoomIn"], ["zoom-out", "zout", "btn.zoomOut"],
                 ["clip-close", "close", "btn.close"], ["proj-close", "close", "btn.close"], ["track-close", "close", "btn.close"],
                 ["export-close", "close", "btn.close"], ["more-close", "close", "btn.close"], ["fx-close", "close", "btn.close"], ["loud-close", "close", "btn.close"], ["book-close", "close", "btn.close"],
                 ["add-close", "close", "btn.close"], ["mc-close", "close", "btn.close"], ["act-close", "close", "btn.close"], ["cp-close", "close", "btn.close"], ["th-close", "close", "btn.close"], ["sc-close", "close", "btn.close"], ["ly-close", "close", "btn.close"], ["as-close", "close", "btn.close"], ["item-close", "close", "btn.close"], ["pr-play", "play", "pr.play"],
                 ["tune-close", "close", "btn.close"]];
    icons.forEach(function (x) { $(x[0]).innerHTML = ICON[x[1]]; setLabel($(x[0]), t(x[2])); });
    var sig = $("sig-in");
    C.SIGS.forEach(function (n) { var o = el("option", "", t("sig.n", { n: n })); o.value = String(n); sig.appendChild(o); });
    var sn = $("snap-in");
    C.GRIDS.concat(["off"]).forEach(function (v) { var o = el("option", "", t("snap." + v)); o.value = v; sn.appendChild(o); });
    setLabel($("title-btn"), t("name.project"));
  }

  function wire() {
    $("proj-btn").addEventListener("click", openProjects);
    $("title-btn").addEventListener("click", renameProject);
    $("undo-btn").addEventListener("click", undo);
    $("redo-btn").addEventListener("click", redo);
    $("import-btn").addEventListener("click", pickAudio);
    $("export-btn").addEventListener("click", openExport);
    $("more-btn").addEventListener("click", openMore);
    $("home-btn").addEventListener("click", function () { seek(0); });
    $("play-btn").addEventListener("click", function () { if (!proj) { ensureProject(); } togglePlay(); });
    $("stop-btn").addEventListener("click", stopBtn);
    $("rec-btn").addEventListener("click", startRecording);
    $("loop-btn").addEventListener("click", toggleLoop);
    $("metro-btn").addEventListener("click", toggleMetro);
    $("zoom-in").addEventListener("click", function () { setZoom(1); });
    $("zoom-out").addEventListener("click", function () { setZoom(-1); });
    $("bpm-in").addEventListener("change", function () {
      var v = parseFloat($("bpm-in").value);
      if (!isFinite(v)) { renderTransport(); return; }
      setProject({ bpm: clamp(Math.round(v), C.MIN_BPM, C.MAX_BPM) });
    });
    $("sig-in").addEventListener("change", function () { setProject({ sig: parseInt($("sig-in").value, 10) }); });
    $("snap-in").addEventListener("change", function () { prefs.snap = $("snap-in").value; savePrefs(); });
    $("master-in").addEventListener("input", function () {
      var v = parseFloat($("master-in").value);
      setLabel($("master-in"), t("f.master") + ": " + dbTxt(v));
      setProject({ vol: v }, burst("master", { live: true }));
    });
    $("add-track").addEventListener("click", openAddTrack);
    var rows = $("rows");
    rows.addEventListener("pointerdown", onRowsDown);
    rows.addEventListener("pointermove", onRowsMove);
    rows.addEventListener("pointerup", onRowsUp);
    rows.addEventListener("pointercancel", onRowsUp);
    rows.addEventListener("dblclick", function (e) {
      var pt = e.target.closest && e.target.closest(".a-pt"), area = pt && pt.closest(".a-lane");
      if (pt && area) { delPoint(area.getAttribute("data-t"), area.getAttribute("data-k"), +pt.getAttribute("data-i")); return; }
    });
    rows.addEventListener("keydown", function (e) {
      var pt = e.target.closest && e.target.closest(".a-pt");
      if (pt) { autoKey(e, pt); return; }
      var cEl = e.target.closest && e.target.closest(".clip");
      if (cEl && e.key === "Enter" && cEl.classList.contains("midi") && selClip === cEl.getAttribute("data-c")) { e.preventDefault(); e.stopPropagation(); openRoll(selClip); return; }
      if (cEl && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); selClip = cEl.getAttribute("data-c"); renderRows(); var f = document.querySelector('.clip[data-c="' + selClip + '"]'); if (f) f.focus(); }
    });
    var ruler = $("ruler");
    ruler.addEventListener("pointerdown", onRulerDown);
    ruler.addEventListener("pointermove", onRulerMove);
    ruler.addEventListener("pointerup", onRulerUp);
    ruler.addEventListener("pointercancel", function () { rdrag = null; if (proj) proj = C.find(data, "projects", proj.id); renderRuler(); });
    ruler.addEventListener("keydown", onRulerKey);
    $("view").addEventListener("wheel", function (e) {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
    // Files dropped from the desktop
    var view = $("view");
    view.addEventListener("dragover", function (e) { if (e.dataTransfer && [].indexOf.call(e.dataTransfer.types || [], "Files") >= 0) { e.preventDefault(); view.classList.add("drop"); } });
    view.addEventListener("dragleave", function () { view.classList.remove("drop"); });
    view.addEventListener("drop", function (e) {
      view.classList.remove("drop");
      var fl = e.dataTransfer && e.dataTransfer.files;
      if (!fl || !fl.length) return;
      e.preventDefault();
      var lane = e.target.closest && e.target.closest(".row.track");
      if (lane) selTrack = lane.getAttribute("data-t");
      routeFiles([].slice.call(fl));
    });
    // Clip bar
    $("split-btn").addEventListener("click", splitSel);
    $("dupclip-btn").addEventListener("click", dupSel);
    $("delclip-btn").addEventListener("click", delSel);
    // STUDIO-DAW D6
    $("item-btn").addEventListener("click", openItem);
    $("glue-btn").addEventListener("click", glueSel);
    $("rev-btn").addEventListener("click", reverseSel);
    $("norm-btn").addEventListener("click", normalizeSel);
    $("item-close").addEventListener("click", function () { hideDlg("item-dlg"); });
    ["it-fis", "it-fos"].forEach(function (id) {
      C.FADE_SHAPES.forEach(function (v) { var o = el("option", "", t("fade." + v)); o.value = v; $(id).appendChild(o); });
    });
    [["it-rate", "rate"], ["it-st", "st"], ["it-fi", "fi"], ["it-fo", "fo"], ["it-fis", "fis"], ["it-fos", "fos"]].forEach(function (x) {
      $(x[0]).addEventListener("change", function () { itemField(x[1], $(x[0]).value); });
    });
    [["it-pan", "pan"], ["it-gain", "gain"]].forEach(function (x) {
      $(x[0]).addEventListener("input", function () { itemField(x[1], $(x[0]).value); });
    });
    [["it-pp", "pp"], ["it-lp", "lp"], ["it-rv", "rv"], ["it-fm", "fm"], ["it-ft", "ft"]].forEach(function (x) {
      $(x[0]).addEventListener("change", function () { itemField(x[1], $(x[0]).checked); });
    });
    $("it-fx").addEventListener("click", function () { if (selClip) { hideDlg("item-dlg"); FX.open("k" + selClip); } });
    $("rk-in").checked = prefs.rk; $("xf-in").checked = prefs.xf; $("rip-in").value = prefs.rip;
    $("pm-in").checked = phoneMode();                                                    // PHONE-1
    $("pm-in").addEventListener("change", function () { prefs.pm = $("pm-in").checked; savePrefs(); showToast(t("pm.next")); });
    $("rk-in").addEventListener("change", function () { prefs.rk = $("rk-in").checked; savePrefs(); });
    $("xf-in").addEventListener("change", function () { prefs.xf = $("xf-in").checked; savePrefs(); });
    $("rip-in").addEventListener("change", function () { prefs.rip = $("rip-in").value; savePrefs(); });
    $("mix-btn").addEventListener("click", toggleMixer);
    $("pk-btn").addEventListener("click", function () { if (Pocket && Pocket.isOpen()) Pocket.close(true); else openPocket(); });
    setLabel($("pk-btn"), t("pk.title"));
    $("fxb-btn").addEventListener("click", toggleFxBrowser);
    setLabel($("fxb-btn"), t("fxb.title"));
    setLabel($("mix-btn"), t("mx.title") + " (Ctrl+M)");
    // right-click on a fade handle or a fade: its next shape; on an automation point: its line's shape (D4)
    $("rows").addEventListener("contextmenu", function (e) {
      var apt = e.target.closest && e.target.closest(".a-pt");
      if (apt) { e.preventDefault(); cyclePointShape(apt); return; }
      var h = e.target.closest && e.target.closest(".c-fh, .c-fade"), cEl = h && h.closest(".clip");
      if (!cEl) return;
      var c = C.find(data, "clips", cEl.getAttribute("data-c"));
      if (!c || C.isMidi(c)) return;
      e.preventDefault();
      var k = h.classList.contains("in") ? "fis" : "fos", sh = C.FADE_SHAPES, nx = sh[(sh.indexOf(c[k] || "lin") + 1) % sh.length], f = {};
      f[k] = nx;
      edit(function () { put("clips", C.normClip(Object.assign({}, c, f))); });
      live(t(k === "fis" ? "f.fadeIn" : "f.fadeOut") + ": " + t("fade." + nx));
    });
    $("clip-close").addEventListener("click", function () { setSel([]); renderRows(); });
    $("gain-in").addEventListener("input", function () { setClip({ gain: parseFloat($("gain-in").value) }, "gain"); });
    $("fi-in").addEventListener("input", function () { setClip({ fi: parseFloat($("fi-in").value) }, "fi"); });
    $("fo-in").addEventListener("input", function () { setClip({ fo: parseFloat($("fo-in").value) }, "fo"); });
    // Dialogs
    $("proj-close").addEventListener("click", function () { hideDlg("proj-dlg"); });
    $("proj-new").addEventListener("click", newProject);
    if (bundleApi()) {
      $("oros-sec").hidden = false;
      $("oros-save").addEventListener("click", saveOros);
      $("oros-open").addEventListener("click", pickOros);
      $("oros-folder").addEventListener("click", openOrosFolder);
    }
    // STUDIO-DAW D11: backups on the orOS disk
    $("bk-sec").hidden = !fsApi();
    $("bk-btn").addEventListener("click", function () { if (!ensureProject()) return; hideDlg("proj-dlg"); openBackups(); });
    $("bk-now").addEventListener("click", function () {
      backupNow(true).then(function (n) { $("bk-status").textContent = n ? t("sb.saved") : t("sb.bad"); if (n) openBackups(); });
    });
    $("bk-close").addEventListener("click", function () { hideDlg("bk-dlg"); });
    $("name-cancel").addEventListener("click", function () { nameDone = null; hideDlg("name-dlg"); });
    $("name-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var v = C.clipLine($("name-in").value, C.MAX_NAME), fn = nameDone;
      nameDone = null;
      hideDlg("name-dlg");
      if (fn && v) fn(v);
    });
    $("track-close").addEventListener("click", function () { hideDlg("track-dlg"); });
    $("track-rename").addEventListener("click", function () {
      var tr = C.find(data, "tracks", dlgTrack);
      if (tr) askName(t("name.track"), tr.name, function (v) { setTrack(tr.id, { name: v }); renderTrackDlg(); });
    });
    $("tvol-in").addEventListener("input", function () {
      var v = parseFloat($("tvol-in").value);
      $("tvol-out").textContent = dbTxt(v);
      setTrack(dlgTrack, { vol: v }, burst("vol" + dlgTrack, { live: true }));
    });
    $("tpan-in").addEventListener("input", function () {
      var v = parseInt($("tpan-in").value, 10);
      $("tpan-out").textContent = panTxt(v);
      setTrack(dlgTrack, { pan: v }, burst("pan" + dlgTrack, { live: true }));
    });
    $("track-up").addEventListener("click", function () { moveTrack(dlgTrack, -1); renderTrackDlg(); });
    $("track-down").addEventListener("click", function () { moveTrack(dlgTrack, 1); renderTrackDlg(); });
    $("track-del").addEventListener("click", function () { var id = dlgTrack; hideDlg("track-dlg"); deleteTrack(id); });
    $("track-fx").addEventListener("click", function () { var id = dlgTrack; hideDlg("track-dlg"); FX.open(id); });
    $("master-fx").addEventListener("click", function () { if (ensureProject()) FX.open("master"); });
    $("more-fx").addEventListener("click", function () { hideDlg("more-dlg"); if (ensureProject()) FX.open("master"); });
    $("fx-play").addEventListener("click", function () { togglePlay(); });
    FX.wire();
    wireKeys2();
    $("track-inst").addEventListener("change", function () {
      var tr = C.find(data, "tracks", dlgTrack);
      if (tr) setSound(tr, $("track-inst").value);
      renderTrackDlg();
    });
    $("track-sfz").addEventListener("click", function () { var f = $("sfz-file"); f.value = ""; f.click(); });
    $("sfz-file").addEventListener("change", function () { importSfz($("sfz-file").files, dlgTrack); });
    $("track-sf2").addEventListener("click", function () { var f = $("sf2-file"); f.value = ""; f.click(); });
    // E8: sample a plugin of this computer
    $("track-as").addEventListener("click", openAutosample);
    $("as-go").addEventListener("click", function () { if (asAll()) startAllPresets(); else runAutosample(); });
    $("as-cont").addEventListener("click", function () { var j = asSaved(); if (j) runAllPresets(j); });
    $("as-what").addEventListener("change", asWhat);
    $("as-group").addEventListener("change", asEstimate);
    document.addEventListener("visibilitychange", function () { if (asJob && !asWake && document.visibilityState === "visible") asWakeOn(); });
    $("as-stop").addEventListener("click", function () { if (asJob) asJob.stop = true; });
    $("as-close").addEventListener("click", function () { if (asJob && !asJob.all) asJob.stop = true; hideDlg("as-dlg"); });   // every preset goes on with the window closed
    ["as-lo", "as-hi", "as-step", "as-vel", "as-hold", "as-tail"].forEach(function (id) { $(id).addEventListener("change", asEstimate); });
    $("sf2-file").addEventListener("change", function () { importSf2($("sf2-file").files[0], dlgTrack); });
    $("sf2-go").addEventListener("click", goSf2);
    $("sf2-cancel").addEventListener("click", function () { sf2Job = null; hideDlg("sf2-dlg"); });
    $("smk-btn").addEventListener("click", makeInstrument);
    $("tx-btn").addEventListener("click", openTransients);                       // E5
    $("spx-btn").addEventListener("click", function () { openSpectral(); });      // R8
    $("spx-close").addEventListener("click", function () { hideDlg("spx-dlg"); });
    $("spx-add").addEventListener("click", spxAdd);
    $("spx-g").addEventListener("input", function () { $("spx-g-out").textContent = dbTxt(+$("spx-g").value); });
    wireSpectralCanvas();
    $("tx-sens").addEventListener("input", trDetect);
    $("tx-str").addEventListener("input", function () { $("tx-str-out").textContent = $("tx-str").value + " %"; });
    $("tx-split").addEventListener("click", function () { trApply("split"); });
    $("tx-quant").addEventListener("click", function () { trApply("quant"); });
    $("tx-warp").addEventListener("click", function () { trApply("warp"); });      // R4
    $("tx-midi").addEventListener("click", function () { trApply("midi"); });
    $("tx-close").addEventListener("click", function () { hideDlg("tx-dlg"); });
    // E6: templates and macros
    $("mc-btn").addEventListener("click", openMacros);
    $("mc-close").addEventListener("click", function () { hideDlg("mc-dlg"); });
    $("mc-new").addEventListener("click", function () { openMacroEditor(null); });
    $("mce-op").addEventListener("change", mceFields);
    $("mce-add").addEventListener("click", mceAdd);
    $("mce-save").addEventListener("click", mceSave);
    $("mce-cancel").addEventListener("click", function () { mcEdit = null; hideDlg("mce-dlg"); });
    $("track-tpl").addEventListener("click", function () { saveTrackTpl(dlgTrack); });
    $("proj-tpl-save").addEventListener("click", saveProjectTpl);
    $("tx-dlg").addEventListener("close", function () { trState = null; trMarks(); });
    $("track-smps").addEventListener("click", openSmpList);
    $("smp-close").addEventListener("click", function () { hideDlg("smp-dlg"); });
    $("fs-close").addEventListener("click", function () { fsStop(); hideDlg("fs-dlg"); });
    $("fs-dlg").addEventListener("close", fsStop);
    $("add-free").addEventListener("click", function () { hideDlg("add-dlg"); openFreeSounds(); });
    $("track-br").addEventListener("click", function () { var id = dlgTrack; hideDlg("track-dlg"); openBridge(id); });
    $("br-connect").addEventListener("click", function () { brLib().then(brConnect, function () { brStatus(t("br.lost")); }); });
    $("br-pair-go").addEventListener("click", brSendCode);
    $("br-code").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); brSendCode(); } });
    $("br-scan").addEventListener("click", function () { brLoad(true); });
    $("br-plugin").addEventListener("change", function () { brClose(); });
    $("br-window").addEventListener("click", brWindow);
    $("br-freeze").addEventListener("click", brFreeze);
    $("br-live").addEventListener("click", brAddLive);
    $("br-close").addEventListener("click", function () { hideDlg("br-dlg"); });
    $("br-dlg").addEventListener("close", brClose);
    $("track-newclip").addEventListener("click", function () { var id = dlgTrack; hideDlg("track-dlg"); newMidiClip(id, playhead); });
    $("track-midi").addEventListener("click", function () { exportTrackMidi(dlgTrack); });
    $("notes-btn").addEventListener("click", function () { if (selClip) openRoll(selClip); });
    $("add-audio").addEventListener("click", function () { hideDlg("add-dlg"); edit(function () { addTrack(); }); });
    $("add-loops").addEventListener("click", function () { hideDlg("add-dlg"); Roll.toggleLoops(true); });
    $("add-close").addEventListener("click", function () { hideDlg("add-dlg"); });
    // D12: compose a part
    $("add-compose").addEventListener("click", function () { hideDlg("add-dlg"); openCompose(); });
    $("cp-close").addEventListener("click", function () { hideDlg("cp-dlg"); });
    $("cp-role").addEventListener("change", cpStyles);
    $("cp-dens").addEventListener("input", function () { $("cp-dens-out").textContent = $("cp-dens").value; });
    $("cp-go").addEventListener("click", function () { cpRun(false); });
    $("cp-again").addEventListener("click", function () { cpRun(true); });
    Roll.wire();
    $("track-auto").addEventListener("click", function () { var id = dlgTrack; hideDlg("track-dlg"); prefs.auto[id] = true; savePrefs(); renderRows(); });
    $("export-close").addEventListener("click", function () { hideDlg("export-dlg"); });
    $("master-loud").addEventListener("click", openLoudness);
    $("proj-tab-songs").addEventListener("click", function () { setProjTab("songs"); });
    $("proj-tab-books").addEventListener("click", function () { setProjTab("books"); });
    $("book-new").addEventListener("click", newBook);
    $("book-close").addEventListener("click", function () { hideDlg("book-dlg"); });
    $("book-back").addEventListener("click", function () { hideDlg("book-dlg"); setProjTab("books"); openProjects(); });
    $("book-rename").addEventListener("click", function () {
      var b = findBook(bookOpen);
      if (b) askName(t("bk.nameAsk"), b.name, function (v) { if (v) bookField(function (x) { x.name = v; }); renderHead(); });
    });
    $("book-pub").addEventListener("change", function () {
      var v = this.value, ti = pubData().filter(function (x) { return x.id === v; })[0];
      bookField(function (x) {
        if (!ti) { delete x.pub; return; }
        var ed = abEdition(ti);
        x.pub = { t: ti.id };
        if (ed && typeof ed.id === "string") x.pub.e = ed.id;
      });
    });
    ["author", "narrator"].forEach(function (k) {
      $("book-" + k).addEventListener("change", function () {
        var v = this.value.trim();
        bookField(function (x) { x.meta = x.meta || {}; if (v) x.meta[k] = v; else delete x.meta[k]; });
      });
    });
    $("book-spec").addEventListener("change", function () { var v = this.value; bookField(function (x) { x.spec = v; }); });
    $("book-addch").addEventListener("click", addChapter);
    $("book-rt-use").addEventListener("click", useRoomTone);
    $("book-fill").addEventListener("click", fillGaps);
    $("book-del").addEventListener("click", deleteBook);
    $("book-check").addEventListener("click", checkBook);
    $("book-norm").addEventListener("click", normaliseBook);
    $("book-unnorm").addEventListener("click", unnormaliseBook);
    $("book-export").addEventListener("click", exportBook);
    $("book-sample").addEventListener("click", setSample);
    $("book-kbps").addEventListener("change", function () { prefs.bkKbps = +this.value; savePrefs(); });
    $("book-aac").addEventListener("change", function () { prefs.bkAac = +this.value; savePrefs(); });
    $("book-m4b").addEventListener("click", exportM4b);
    $("book-dur").addEventListener("click", bookDurToPublishing);
    $("export-loud").addEventListener("click", function () { hideDlg("export-dlg"); openLoudness(); });
    $("loud-close").addEventListener("click", closeLoudness);
    $("loud-dlg").addEventListener("close", function () { ldRefStop(); ld.job++; ldBusy(false); });
    $("ld-target").addEventListener("change", function () { prefs.ldT = this.value; savePrefs(); $("ld-addbox").hidden = true; ldCustomUi(); ldVerdict(); });
    $("ld-ci").addEventListener("change", ldCustomSet);                         // LD-MATCH
    $("ld-ctp").addEventListener("change", ldCustomSet);
    $("ld-match").addEventListener("click", function () { ldMatch(false); });
    $("ld-addyes").addEventListener("click", function () { ldMatch(true); });
    $("ld-addno").addEventListener("click", function () { $("ld-addbox").hidden = true; });
    $("ld-mstop").addEventListener("click", function () { if (ld.match) ld.match.stop = true; });
    $("ld-reset").addEventListener("click", function () {
      if (ld.node) { try { ld.node.port.postMessage("reset"); } catch (e) {} }
      if (ld.live) ld.live = Object.assign({}, ld.live, { i: -200, lra: 0, mmax: -200, smax: -200, tp: 0, sp: 0 });
      ld.cur = null; ld.curPid = "";
      ldShowLive(); ldReport();
    });
    $("ld-song").addEventListener("click", ldMeasureSong);
    $("ld-file").addEventListener("click", ldMeasureFile);
    $("ld-ref").addEventListener("click", ldPickRef);
    $("ld-refplay").addEventListener("click", ldRefPlay);
    $("ld-refdrop").addEventListener("click", function () { ldRefStop(); ld.ref = null; $("ld-status").textContent = ""; refDrop(); ldReport(); });
    // E7: the reference in time with the song
    $("ab-btn").addEventListener("click", function () { refSwitch(!rf.on); });
    $("ld-refoff").addEventListener("change", function () {
      var r = proj && proj.ref, v = parseFloat($("ld-refoff").value);
      if (!r || !isFinite(v)) return;
      setProject({ ref: Object.assign({}, r, { off: v }) });
      refRestart();
    });
    $("export-go").addEventListener("click", function () { doExport("file"); });
    $("export-stems").addEventListener("click", openSx);
    $("export-rq").addEventListener("click", rqAddMix);                       // R6: the render queue
    $("export-rq-open").addEventListener("click", openRq);
    $("sx-rq").addEventListener("click", rqAddStems);
    $("rq-go").addEventListener("click", runRq);
    $("rq-stop").addEventListener("click", function () { if (rqBusy) rqBusy.stop = true; });
    $("rq-clear").addEventListener("click", function () { rqKeep([]); renderRq(); });
    $("rq-close").addEventListener("click", function () { hideDlg("rq-dlg"); });
    $("sx-go").addEventListener("click", goStems);
    $("sx-close").addEventListener("click", function () { hideDlg("sx-dlg"); });
    $("tc-btn").addEventListener("click", openTempo);
    $("tc-add").addEventListener("click", addTempo);
    $("rg-add").addEventListener("click", addRegion);
    $("tc-close").addEventListener("click", function () { hideDlg("tc-dlg"); });
    $("export-cr-copy").addEventListener("click", copyCredits);
    $("export-cr-save").addEventListener("click", saveCredits);
    $("lic-btn").addEventListener("click", openLic);
    $("stems-btn").addEventListener("click", openStems);
    $("stems-cancel").addEventListener("click", function () { if (stm.ctrl) stm.ctrl.abort(); else hideDlg("stems-dlg"); });
    $("stems-go").addEventListener("click", startStems);
    $("stems-forget").addEventListener("click", forgetStems);
    $("vc-btn").addEventListener("click", openVoice);
    $("vc-cancel").addEventListener("click", function () { if (vc.ctrl) vc.ctrl.abort(); else { if (vc.audio) vc.audio.pause(); hideDlg("vc-dlg"); } });
    $("vc-go").addEventListener("click", startVoice);
    $("vc-forget").addEventListener("click", forgetVoice);
    $("vc-before").addEventListener("click", function () { vcPreview(false); });
    $("vc-after").addEventListener("click", function () { vcPreview(true); });
    $("vc-all").addEventListener("change", function () { vc.all = $("vc-all").checked; if (window.OrosVoiceClean) renderVoice(window.OrosVoiceClean); });
    $("vc-dlg").addEventListener("cancel", function (e) { if (vc.ctrl) e.preventDefault(); });
    $("vc-dlg").addEventListener("close", function () { if (vc.audio) vc.audio.pause(); });
    $("tm-btn").addEventListener("click", function () { openToMidi("clip"); });
    // STUDIO-DAW D7
    $("tune-btn").addEventListener("click", openTune);
    $("key-btn").addEventListener("click", openKey);
    $("rh-btn").addEventListener("click", openRhythms);
    $("key-k").addEventListener("change", setKeyFromDlg);
    $("key-s").addEventListener("change", setKeyFromDlg);
    $("key-detect").addEventListener("click", detectKey);
    $("key-d").addEventListener("change", setKeyFromDlg);                     // TH-2
    $("key-dfind").addEventListener("click", findDromos);
    $("th-close").addEventListener("click", function () { hideDlg("th-dlg"); });
    $("sc-close").addEventListener("click", scClose);
    $("sc-dlg").addEventListener("cancel", function () { sc.turn++; $("sc-paper").textContent = ""; });
    $("sc-scope").addEventListener("change", scRun);
    $("sc-chords").addEventListener("change", scRun);
    $("sc-save").addEventListener("click", scSave);
    $("ly-close").addEventListener("click", function () { hideDlg("ly-dlg"); });          // TH-4
    $("ly-save").addEventListener("click", function () { saveLyrics(); });
    $("ly-check").addEventListener("click", function () { var c = saveLyrics(); if (c) openCheck(c.t); });
    $("ly-text").addEventListener("input", lySum);
    $("pr-lyrics").addEventListener("click", function () { if (Roll && Roll.clipId()) openLyrics(Roll.clipId()); });
    $("th-again").addEventListener("click", thRun);
    $("pr-check").addEventListener("click", function () { var c = Roll && C.find(data, "clips", Roll.clipId()); if (c) openCheck(c.t); });
    $("key-tuner").addEventListener("click", function () { hideDlg("key-dlg"); openTuner(prefs.arm || ""); });
    $("key-close").addEventListener("click", function () { hideDlg("key-dlg"); });
    $("track-pc").addEventListener("click", function () { var id = dlgTrack; hideDlg("track-dlg"); addPitchCorrection(id); });
    $("track-tuner").addEventListener("click", function () { var id = dlgTrack; hideDlg("track-dlg"); openTuner(id); });
    $("kb-hum").addEventListener("click", function () { openToMidi("hum"); });
    $("tm-rec").addEventListener("click", tmRecord);
    $("tm-cancel").addEventListener("click", function () { if (tm.rec) tm.rec.stop(); if (tm.ctrl) tm.ctrl.abort(); else hideDlg("tm-dlg"); });
    $("tm-go").addEventListener("click", startToMidi);
    $("tm-dlg").addEventListener("cancel", function (e) { if (tm.ctrl) e.preventDefault(); });
    $("tm-dlg").addEventListener("close", function () { if (tm.rec) tm.rec.stop(); });
    $("stems-dlg").addEventListener("cancel", function (e) { if (stm.ctrl) e.preventDefault(); });
    $("lic-cancel").addEventListener("click", function () { hideDlg("lic-dlg"); });
    $("lic-form").addEventListener("submit", function (e) { e.preventDefault(); saveLic(); });
    $("export-music").addEventListener("click", function () { doExport("music"); });
    $("export-lyrics").addEventListener("click", function () { doExport("lyrics"); });
    $("export-ring").addEventListener("click", makeRingtone);
    $("export-send").addEventListener("click", function () { doExport("send"); });
    $("export-pod").addEventListener("click", function () { hideDlg("export-dlg"); podSoon(function (P) { P.open(); }); });
    $("export-mk").addEventListener("click", function () { hideDlg("export-dlg"); podSoon(function (P) { P.markers(); }); });
    $("more-close").addEventListener("click", function () { hideDlg("more-dlg"); });
    $("more-dlg").addEventListener("close", ioTestOff);
    $("io-mode").addEventListener("change", function () { prefs.io.on = $("io-mode").value === "br"; savePrefs(); renderIo(); });
    $("io-connect").addEventListener("click", renderIo);
    $("io-refresh").addEventListener("click", function () { ioTestOff(); ioLoad(); });
    $("io-pair-go").addEventListener("click", ioSendCode);
    $("io-code").addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); ioSendCode(); } });
    $("io-be").addEventListener("change", function () { ioPick("be", $("io-be").value); });
    $("io-in").addEventListener("change", function () { ioPick("inp", $("io-in").value); });
    $("io-out").addEventListener("change", function () { ioPick("out", $("io-out").value); });
    $("io-ch").addEventListener("change", function () { ioPick("ch", $("io-ch").value); });
    $("io-ex").addEventListener("change", function () { ioPick("ex", $("io-ex").value === "1"); });
    $("io-test").addEventListener("click", ioTestToggle);
    $("io-fx").addEventListener("change", ioFxPick);
    $("io-fx-win").addEventListener("click", ioFxWindow);
    $("io-midi").addEventListener("change", function () { prefs.io.fx.midi = $("io-midi").value; savePrefs(); ioTestOff(); });
    $("io-fx-wet").addEventListener("change", function () { prefs.io.fx.wet = $("io-fx-wet").value === "1"; savePrefs(); });
    $("io-fx-gain").addEventListener("input", function () {
      prefs.io.fx.gain = clamp(parseInt($("io-fx-gain").value, 10) || 0, 0, 200);
      $("io-fx-gout").textContent = prefs.io.fx.gain + "%";
      savePrefs();
      if (ioLive && BRG) BRG.liveSet({ gain: prefs.io.fx.gain / 100 }).then(null, function () {});
    });
    $("in-dev").addEventListener("change", function () { prefs.inDev = $("in-dev").value; savePrefs(); });
    $("out-dev").addEventListener("change", function () { prefs.outDev = $("out-dev").value; savePrefs(); applyOutput(); });
    $("dev-refresh").addEventListener("click", askDeviceNames);
    $("cin-in").addEventListener("change", function () { prefs.cin = parseInt($("cin-in").value, 10) || 0; savePrefs(); });     // R3
    $("punch-in").addEventListener("change", function () { prefs.punch = $("punch-in").checked; savePrefs(); });
    $("scrub-in").addEventListener("change", function () { prefs.scrub = $("scrub-in").checked; savePrefs(); });
    $("env-btn").addEventListener("click", function () { showEnv(prefs.tenv === "v" ? "p" : prefs.tenv === "p" ? "p" : "v"); });
    $("ll-on").addEventListener("change", llSave);
    $("ll-buf").addEventListener("change", llSave);
    $("lat-in").addEventListener("input", function () { prefs.lat = parseInt($("lat-in").value, 10) || 0; savePrefs(); $("lat-out").textContent = t("ms", { n: prefs.lat }); });
    $("mvol-in").addEventListener("input", function () { prefs.mvol = parseInt($("mvol-in").value, 10) || 0; savePrefs(); $("mvol-out").textContent = prefs.mvol + "%"; });
    // Dialogs close on the backdrop
    [].forEach.call(document.querySelectorAll("dialog"), function (d) {
      d.addEventListener("click", function (e) { if (e.target === d) { if (d.id === "name-dlg") nameDone = null; hideDlg(d.id); } });
      d.addEventListener("close", function () { var box = $("toast"); if (box && box.parentNode === d) document.body.appendChild(box); });
    });
    var rz = null;
    window.addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(renderLanes, 80); });
    window.addEventListener("pagehide", function () {
      flush();
      if (recording) stopRecording();
      stopNodes();
      kbAllOff();
      if (FX) FX.dropPreview();
      if (Roll) Roll.stopPreview();
      if (vaultUnsub) { try { vaultUnsub(); } catch (e) {} vaultUnsub = null; }
    });
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") flush(); });
    wireKeyboard();
    wireActions();                                   // R1/R2
  }

  // what fx.js needs from here
  function makeFx() {
    FX = window.StudioFX({
      C: C, t: t, el: el, setLabel: setLabel, numTxt: numTxt, version: VER,
      data: function () { return data; }, proj: function () { return proj; },
      audio: function () { return actx; }, isPlaying: function () { return !!playing; },
      previewOut: function (a) { return synthBus(a); },
      fsApi: fsApi, decode: decode, showToast: showToast, burst: burst,
      keyParams: function (id) { return C.keyParams(id, proj && proj.key); },
      undoToast: function (text) { undoToast(text, function () { undo(); }); },
      showDlg: showDlg, hideDlg: hideDlg,
      pickFiles: function (accept) {
        var dlg = dialogHost();
        return Promise.resolve(dlg && typeof dlg.openFiles === "function" ? dlg.openFiles(accept) : localPickFiles(accept));
      },
      clipName: clipName,
      saveFile: function (blob, name, mime, desc, ext) { return saveFileP(blob, name, mime, desc, ext); },
      armLane: armLane, touched: touchedParam,
      setTunings: function (tu) { setProject({ tu: tu || undefined }); },   // TUN-SONG
      brWindow: blWindow, brState: blState,           // D8
      setFx: function (key, items, opts) {
        if (key === "master") setProject({ fx: items }, opts);
        else if (/^kc/.test(key)) {                       // a clip's take FX (D6)
          var c = C.find(data, "clips", key.slice(1));
          if (c) edit(function () { put("clips", C.normClip(Object.assign({}, c, { fx: items.slice(0, C.MAX_TAKE_FX) }))); }, opts);
        }
        else setTrack(key, { fx: items }, opts);
      }
    });
  }

  // what remote.js needs from here: the console, nothing else
  var RELAY = "https://oros-mail-relay.koulaxizis.workers.dev";   // = mail.js
  var peakBuf = null;
  function peakOf(an) {
    if (!an) return 0;
    if (!peakBuf || peakBuf.length !== an.fftSize) peakBuf = new Float32Array(an.fftSize);
    an.getFloatTimeDomainData(peakBuf);
    var pk = 0;
    for (var i = 0; i < peakBuf.length; i++) { var v = Math.abs(peakBuf[i]); if (v > pk) pk = v; }
    return pk;
  }
  function fxList(items) {
    return (items || []).map(function (x) { return { u: x.u, id: x.id, on: x.on, name: FX.nameOf(x.id) }; });
  }
  function makeRemote() {
    Remote = window.StudioRemote({
      C: C, t: t, el: el, setLabel: setLabel, ICON: ICON, relay: RELAY,
      showToast: showToast, showDlg: showDlg, hideDlg: hideDlg, dbTxt: dbTxt, panTxt: panTxt,
      wakeAudio: function () { if (audio()) resume(); },
      fx: FX, data: function () { return data; }, numTxt: numTxt,
      srate: function () { return actx ? actx.sampleRate : 48000; },
      isPlaying: function () { return !!playing; },
      snapshot: function () {
        if (!proj) return null;
        return {
          name: proj.name || t("proj.untitled"), bpm: proj.bpm, sig: proj.sig, vol: proj.vol, loop: !!proj.loop.on,
          metro: !!prefs.metro, playing: !!playing, rec: recording, pos: playing ? position() : playhead, len: songLen(),
          mfx: fxList(proj.fx),
          tracks: tracks().map(function (tr) {
            return { id: tr.id, name: tr.name, color: tr.color, vol: tr.vol, pan: tr.pan, mute: !!tr.mute, solo: !!tr.solo,
                     arm: prefs.arm === tr.id, fx: fxList(tr.fx), ins: nxOf(tr) ? nxKind(nxOf(tr).id) : undefined };
          })
        };
      },
      meters: function () {
        return {
          pos: playing ? position() : playhead,
          tracks: tracks().map(function (tr) { var n = trackNodes[tr.id]; return playing && n ? peakOf(n.meter) : 0; }),
          master: playing ? peakOf(analyser) : 0
        };
      },
      togglePlay: togglePlay, stop: stopBtn, record: startRecording, toggleLoop: toggleLoop, toggleMetro: toggleMetro,
      seek: function (sec) { seek(sec); Remote.changed(); },
      setBpm: function (v) { setProject({ bpm: v }); },
      setMaster: function (v) { setProject({ vol: v }, burst("master", { live: true })); },
      setTrack: function (id, f) { setTrack(id, f, burst("r" + Object.keys(f).join("") + id, { live: true })); },
      arm: armTrack,
      // a pad or key on the tablet (v 0: let go): the track's NULL instrument plays it, and a MIDI take on that track keeps it
      note: function (id, n, v) {
        var tr = C.find(data, "tracks", id);
        if (!tr || !proj || tr.p !== proj.id || !nxOf(tr)) return;
        nxNote(tr, v ? 0x99 : 0x89, n, v);
        if (midiRec && midiRec.tid === id) recEvent(v ? "on" : "off", n, v);
      },
      toggleFx: function (key, u, on) {
        var tr = key === "master" ? null : C.find(data, "tracks", key);
        var items = key === "master" ? (proj ? proj.fx : []) : (tr ? tr.fx : []);
        if (!items.some(function (x) { return x.u === u && x.on !== on; })) return;
        items = items.map(function (x) { return x.u === u ? Object.assign({}, x, { on: on }) : x; });
        if (key === "master") setProject({ fx: items }); else setTrack(key, { fx: items });
        FX.render();
      }
    });
  }

  // Remote for orOS Studio (STUDIO-RA, studio/remote/ frames
  // index.html?remote): only the join screen and the console. No
  // project is read or written, nothing is synced, no audio starts; the
  // effect files load only for the interfaces the remote draws.
  var REMOTE_FILES = ["../qr/qr-encode.js", "remote.js"];
  function remoteReady() {
    if (Remote) return Promise.resolve(Remote);
    return (window.StudioRemote ? Promise.resolve() : lateLoad(REMOTE_FILES)).then(function () {
      if (!Remote) { makeRemote(); Remote.wire(); }
      return Remote;
    });
  }
  // STUDIO-LAZY: until remote.js is in, the three buttons that open
  // Studio Remote load it; once it has wired its own handlers, the
  // press is passed on to them. A tablet that scanned a QR code
  // (#studio-remote=<code>) loads it at once.
  function remoteLazy() {
    if (window.StudioRemote) { makeRemote(); Remote.wire(); return; }
    var ids = ["remote-ind", "more-remote", "more-join"];
    var stubs = {};
    var go = function (id) {
      ids.forEach(function (x) { var b = $(x); if (b) b.removeEventListener("click", stubs[x]); });
      remoteReady().then(function () { if (id) $(id).click(); }, function () { showToast(t("toast.lateFail")); });
    };
    ids.forEach(function (x) {
      var b = $(x);
      stubs[x] = function (e) { e.stopImmediatePropagation(); go(x); };
      if (b) b.addEventListener("click", stubs[x]);
    });
    var h = "";
    try { h = window.parent.location.hash || ""; } catch (e) {}
    if (/^#studio-remote=[0-9]{6}$/.test(h)) go(null);
  }
  function bootRemote() {
    makeFx();
    applyI18n();
    remoteReady().then(function (R) { R.app(); }, function () { showToast(t("toast.lateFail")); });
  }

  function boot() {
    if (/[?&]remote(&|$)/.test(location.search)) { bootRemote(); return; }
    load();
    loadPrefs();
    makeFx();
    makeRoll();
    applyI18n();
    wire();
    remoteLazy();      // STUDIO-LAZY: remote.js loads on first use
    registerSync();
    inheritPalette();
    watchPalette();
    watchVault();
    var start = (prefs.cur && C.find(data, "projects", prefs.cur)) || C.newestFirst(data.projects)[0] || null;
    openProject(start);
    drawMeter();
    if (prefs.pkOpen === true || (prefs.pkOpen === null && touchOnly())) openPocket();   // POCKET-1: a phone starts in Pocket
    // a file from the system's "Open with" that arrived before Studio did
    try {
      if (window.parent && window.parent !== window && typeof window.parent.__orosTakeTarget === "function") {
        var pending = window.parent.__orosTakeTarget("studio");
        if (pending) openTarget(pending);
      }
    } catch (e) {}
    // the catalog also names the NULL instruments the tracks play
    FX.loadCatalog().then(function () { if (proj) { renderRows(); syncKb(); renderTrackDlgIfOpen(); } keepFxOffline(); }, function () {});
    // the instrument packs (oros-sounds): their names and the sound lists
    SND.catalog().then(function (l) { if (l.length && proj) { renderRows(); syncKb(); renderTrackDlgIfOpen(); } });
    SND.useDisk(fsApi);
    SND.scan().then(function (l) { if (l.length && proj) { renderRows(); syncKb(); renderTrackDlgIfOpen(); } });
  }
  // every effect the projects use, kept for offline use (fx.js keepOffline)
  function keepFxOffline() {
    if (!FX) return;
    var ids = {};
    data.projects.concat(data.tracks).forEach(function (x) { (x.fx || []).forEach(function (f) { if (f && f.id) ids[f.id] = true; }); });
    FX.keepOffline(Object.keys(ids));
  }

  boot();
})();
