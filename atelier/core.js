// ============================================================
// orOS Atelier — core (v1.0.0)
// Graphic design for everyone (social posts, posters, invitations,
// cards, thumbnails, logos…), offline-first. The engine is
// ../designkit/ (shared with Layout): model + merge, text, assets,
// fx (shapes, effects, filters), media (open sources, phase 2).
// Files:
//   ax.js        Atelier's item extras + text layout + templates
//   templates.js starter templates (data)
//   core.js      i18n, state, storage, sync, undo, home, boot
//   draw.js      canvas drawing (editor, thumbnails, exports)
//   editor.js    the stage: view, selection, move / resize / rotate,
//                snapping, text editing, crop, pages strip
//   panels.js    side drawer (templates, elements, text, uploads,
//                background, colour, effects, filters…) + context bar
//   io.js        PNG / JPG / PDF export, .orosdesign packages, uploads
// Data:
//   - designs: one file each in /internal/Atelier ("<name> · <id>
//     .orosdesign", a JSON package), synced per file by Vault Drive
//     (designkit/docstore.js, AT-DISK, section 3b); without the orOS
//     disk they stay in oros-atelier-data as before
//   - synced slice "atelier" (oros-atelier-data): designkit model v1
//     with Atelier extras on items (`ax`, see ax.js); with the disk
//     only the old devices' copy (merged in, never grown)
//   - images: /internal/Assets/<sha256>.<ext> on the orOS disk,
//     synced per file by Vault Drive (designkit/assets.js, R30)
//   - device-local (R10): oros-atelier-prefs ({ doc }),
//     oros-atelier-data-broken (rescue copy), oros-atelier-index (the
//     designs' list for search and the Assistant), oros-atelier-open
//     (the open design, merged back at the next start)
//   - undo history: memory only
// ============================================================
(function () {
  "use strict";

  var AT = window.AT = {};
  var DK = window.orosDK;
  var M = AT.M = DK.model, T = AT.T = DK.text, FX = AT.FX = DK.fx;
  var A = AT.A = DK.assets, AX = AT.AX = window.AtelierAX;
  AT.PRESETS = window.ATELIER_PRESETS; AT.TEMPLATES = window.ATELIER_TEMPLATES;

  var STORAGE_KEY = "oros-atelier-data";
  var PREFS_KEY   = "oros-atelier-prefs";
  var UNDO_MAX    = 100;
  var DOC_WARN    = 300 * 1024;
  AT.STORAGE_KEY = STORAGE_KEY;
  var INDEX_KEY = "oros-atelier-index", OPEN_KEY = "oros-atelier-open", DISK_DIR = "/internal/Atelier";
  AT.INDEX_KEY = INDEX_KEY; AT.OPEN_KEY = OPEN_KEY; AT.DISK_DIR = DISK_DIR;

  // ---------- 1. i18n ----------
  // orosI18n (../i18n.js): the full language code, a pack language included.
  function appLang() {
    if (window.orosI18n) return window.orosI18n.lang();
    try {
      var l = localStorage.getItem("oros-lang") ||
              (window.parent && window.parent.orosLang) || "en";
      return l === "el" ? "el" : "en";
    } catch (e) { return "en"; }
  }
  var LANG = AT.LANG = appLang();

  var STRINGS = {
    en: {
      "app.name": "Atelier", "loading": "Loading fonts…",
      "home.make": "What will you make?", "home.templates": "Start from a template", "home.designs": "Your designs",
      "home.custom": "Custom size", "home.import": "Import", "home.search": "Search designs",
      "home.count": "{n} designs", "home.count1": "1 design", "home.none": "No design matches.",
      "home.empty": "Your designs will show up here. Pick a size or a template to begin.",
      "home.pages": "{n} pages", "home.pages1": "1 page",
      "doc.untitled": "Untitled design", "doc.copy": "{name} (copy)",
      "card.open": "Open", "card.rename": "Rename", "card.dup": "Duplicate", "card.asTpl": "Use as my template", "card.noTpl": "Stop using as my template", "tpl.mineOn": "Saved under My templates. Tap it there to start a new design from it.", "card.pkg": "Save as package", "card.del": "Delete",
      "custom.title": "Custom size", "custom.w": "Width", "custom.h": "Height", "custom.unit": "Units",
      "custom.px": "Pixels (screen)", "custom.mm": "Millimetres (print)", "custom.range": "Between {a} and {b} {u}.",
      "ed.back": "Designs", "ed.undo": "Undo", "ed.redo": "Redo", "ed.zin": "Zoom in", "ed.zout": "Zoom out",
      "ed.fit": "Fit to screen", "ed.more": "More", "ed.export": "Download", "ed.rename": "Rename design",
      "more.resize": "Resize and translate…", "more.collage": "Photo collage", "ctx.collage": "Collage", "tab.collage": "Photo collage", "more.pkg": "Save as package (.orosdesign)", "more.sendTo": "Send to…", "send.fail": "The picture could not be sent.", "more.credits": "Credits",
      "more.selall": "Select all", "more.copy": "Copy", "more.paste": "Paste",
      "tab.templates": "Templates", "tab.elements": "Elements", "tab.text": "Text", "tab.uploads": "Uploads",
      "tab.background": "Background", "tab.colour": "Colour", "tab.effects": "Effects", "tab.filters": "Filters",
      "tab.adjust": "Adjust", "tab.position": "Position", "tab.mask": "Shape",
      "drawer.close": "Close panel",
      "tab.sources": "Sources",
      "ctx.video": "Video", "tab.video": "Video", "vd.upload": "Add video or sound",
      "vd.working": "Reading the file…", "vd.added": "Video added.", "vd.soundAdded": "Sound added to this page.",
      "vd.fail": "The file could not be added.", "vd.type": "This file is not a video or sound Atelier can play (MP4, WebM, MP3, M4A, OGG, WAV).",
      "vd.big": "The file is too large (videos up to 100 MB, sounds up to 30 MB).", "vd.long": "The file is too long (up to 30 minutes).",
      "vd.pick": "Select a video to change it.", "vd.reading": "Reading the video…",
      "vd.missing": "This video is not on this device yet; it arrives with sync.",
      "vd.trim": "Trim", "vd.from": "Start", "vd.to": "End", "vd.len": "The whole video is {s} long.",
      "vd.sound": "Sound", "vd.mute": "No sound", "vd.vol": "Volume", "vd.playback": "Playback", "vd.loop": "Play again when it ends",
      "vd.fitPage": "Show the page for {s} s (the video's length)", "vd.fitted": "The page now shows for {s} s.",
      "vd.hint": "Videos play in Play and in Download › Video (with their sound). Pictures, PDF, PowerPoint and the slide show use their first frame.",
      "vd.pageSound": "Page sound", "vd.noSound": "No sound on this page.", "vd.addSound": "Add a sound",
      "vd.startAt": "Start at", "vd.allPages": "Use on all pages", "vd.allDone": "Every page now has this sound.",
      "vd.replace": "Replace", "vd.removeSound": "Remove",
      "vd.soundHint": "Pages that share a sound play it on without starting over. It plays in Play, Present and Download › Video.",
      "an.stop": "Stop",
      "tab.brand": "Brand kit", "col.brand": "Brand colours",
      "tab.ai": "AI", "ai.menu": "Write with AI", "ai.cut": "Remove background", "ai.erase": "Magic eraser", "ai.grab": "Magic grab", "ai.edit": "Magic edit", "ai.expand": "Magic expand", "ai.pics": "Picture tools",
      "br.intro": "Your colours, fonts and logos, on all your devices.", "br.edit": "Edit", "br.done": "Done",
      "br.colors": "Colours", "br.pickEl": "Select an element first, then tap a colour.", "br.remove": "Remove",
      "br.noColors": "No brand colours yet.", "br.addColor": "Add colour", "br.fromDesign": "From this design",
      "br.swIn": "Import swatches (.ase, .aco)", "br.swOut": "Save as swatches (.ase)", "br.swGroup": "Brand colours", "br.swFile": "brand-colours",
      "br.swBad": "That is not an Adobe swatch file (.ase or .aco).", "br.swFull": "The Brand kit holds up to {n} colours.", "br.swNothing": "No new colours in this file.",
      "br.added": "{n} colours added.", "br.nothingNew": "No new colours in this design.",
      "br.fonts": "Fonts", "br.slot.h": "Heading", "br.slot.s": "Subheading", "br.slot.t": "Body text",
      "br.notSet": "Not set", "br.addText": "Add a text in this font", "br.useSel": "Use selected",
      "br.fontsHint": "Select a text and tap \u201cUse selected\u201d to keep its font. The Text panel then uses these fonts.",
      "br.logos": "Logos", "br.logo": "Logo", "br.addLogo": "Add logo",
      "br.style": "My style", "br.styleNone": "Your designs will show their style here: the fonts, sizes and colours you use most.",
      "br.styleOf": "In your {kind} designs ({n}): the fonts, sizes (% of the short side) and colours you use most.",
      "br.styleHint": "The Assistant uses this style for new texts. Tap a colour to keep it in the brand kit.",
      "br.kind.square": "square", "br.kind.4:5": "4:5", "br.kind.9:16": "9:16 (story)", "br.kind.16:9": "16:9 (slide)", "br.kind.A portrait": "A4 portrait", "br.kind.bookmark": "bookmark", "br.kind.banner": "banner",
      "tab.fonts": "Fonts", "fn.pick": "Select a text to change its font.", "fn.mine": "Your fonts", "fn.cols": "Collections", "fn.docCol": "This design's collection (listed first)", "fn.docCol.none": "None", "fn.notHere": "not on this device yet",
      "fn.offlineOk": "always available", "fn.inDesign": "in this design", "fn.more": "More fonts (Fontsource)",
      "fn.search": "Search fonts", "fn.greek": "Only fonts with Greek letters", "fn.hasGreek": "Greek",
      "fn.browse": "Show all", "fn.loading": "Getting the font…", "fn.fail": "The font could not be fetched.",
      "fn.offline": "You are offline: only fonts already on this device can be used.",
      "fn.hint": "Free fonts with open licences. A font is downloaded the first time you use it and then works offline on this device. Letters a font lacks show in Sans.",
      "imp.file": "From files (.pptx, .pdf, pictures, packages or a .zip of them)…", "imp.disk": "From a folder in Files…", "imp.diskTitle": "Import a folder from Files", "imp.diskUp": "Up", "imp.diskGo": "Import", "imp.diskLooking": "Looking for designs…", "imp.diskFound": "{n} designs (.orosdesign, .pptx) here and in the folders inside.", "imp.diskNone": "No designs (.orosdesign, .pptx) here or in the folders inside.", "imp.many": "{n} designs imported", "imp.manyBad": "{n} designs imported; {bad} files could not be opened", "imp.folder": "From an unzipped package folder…", "imp.canva": "From your Canva account…",
      "home.select": "Select", "home.picked": "{n} selected", "home.fromCanva": "From Canva ({n})", "home.delSel": "Delete ({n})",
      "home.delAsk": "Delete {n} designs?", "home.delOk": "Delete", "home.deleted": "{n} designs deleted.",
      "del.one": "Delete “{name}”?", "del.files": "Also delete the files nothing else uses (pictures, videos, sounds): {n}",
      "del.filesHint": "Files another design, Slides or Layout still uses are kept. Deleted files cannot be brought back, and Vault Drive deletes them on your other devices too.",
      "del.done": "Deleted. Files deleted too: {n}.",
      "fo.all": "All", "fo.newShort": "New folder", "fo.new": "New folder", "fo.newMove": "New folder…", "fo.none": "No folder",
      "fo.move": "Move ({n})", "fo.moveOne": "Move to folder…", "fo.moved": "{n} moved to {f}.", "fo.movedOut": "{n} taken out of their folder.",
      "fo.rename": "Rename folder", "fo.delete": "Delete folder", "fo.options": "Folder options",
      "fo.delAsk": "Delete the folder “{f}”? Its designs are kept and go back to All.", "fo.deleted": "Folder “{f}” deleted.",
      "fo.empty": "This folder is empty. Use Select › Move, or a design's ⋯ › Move to folder.",
      "fm.h": "Files on this device", "fm.open": "Manage files…", "fm.short": "Files", "fm.title": "Pictures, videos and sounds",
      "fm.hint": "Every picture, video and sound you uploaded or imported, biggest first. Files still used by a design (here, in Slides or in Layout) cannot be deleted; delete those designs first.",
      "fm.count": "{n} files, {size} · {free} not used", "fm.allFree": "Select all unused ({n})", "fm.del": "Delete {n} ({size})",
      "fm.ask": "Delete {n} files? Vault Drive deletes them on your other devices too.", "fm.done": "{n} files deleted.",
      "fm.inUse": "In use", "fm.unused": "Not used", "fm.picture": "Picture", "fm.video": "Video",
      "fm.listing": "Reading the list of files…", "fm.reading": "Reading files… {i} of {n}",
      "fm.fail": "The files could not be read ({why}). Close this window and try again; if it keeps happening, restart orOS.",
      "fm.nofs": "The orOS disk is not available here.", "fm.cantTell": "Could not check which files are in use, so none can be deleted now.",
      "cv.title": "Import from Canva", "cv.intro": "Bring your Canva designs over in one go. Each one is exported from Canva as PowerPoint and opened here as a new design.",
      "cv.checking": "Checking the connection…", "cv.off": "This orOS relay has no Canva connection set up yet. You can still download a design from Canva as PowerPoint and use Import › From a file.",
      "cv.connect": "Connect to Canva", "cv.connectHint": "A Canva window opens: sign in and allow access to your designs. Atelier only reads them; your Canva sign-in stays on this device.",
      "cv.waiting": "Finish in the Canva window…", "cv.popup": "The Canva window was blocked. Allow pop-ups for orOS and try again.",
      "cv.denied": "Canva did not give access.", "cv.auth": "The Canva connection has ended. Connect again.", "cv.rate": "Canva asks to slow down. Try again in a minute.",
      "cv.license": "Uses paid Canva content that cannot be exported.", "cv.approval": "Waiting for approval in your Canva team.", "cv.fail": "Canva could not be reached or did not answer.",
      "cv.slow": "Canva took too long to prepare it.", "cv.again": "Try again", "cv.relay": "The orOS relay that talks to Canva did not answer ({why}). Check your connection and try again.", "cv.big": "The PowerPoint from Canva is over 60 MB.",
      "cv.net": "Canva could not be reached.", "cv.said": "Canva said: {msg}", "cv.read": "The PowerPoint from Canva could not be read: {msg}",
      "cv.retry": "Try the failed ones again", "cv.replace": "Replace designs imported before (their changes here are lost)",
      "cv.replaced": "{n} earlier copies replaced.",
      "cv.search": "Search your Canva designs", "cv.none": "No designs found.", "cv.untitled": "Untitled design", "cv.pages": "{n} pages", "cv.page1": "1 page", "cv.imported": "imported",
      "cv.all": "Select all", "cv.none.sel": "Select none", "cv.import": "Import {n}", "cv.disconnect": "Disconnect",
      "cv.working": "Importing {i} of {n}…", "cv.stop": "Stop", "cv.stopping": "Stopping after this design…",
      "cv.done": "{n} designs imported.", "cv.lost": "{n} elements could not be brought over.",
      "tab.animate": "Animate", "ctx.animate": "Animate", "more.present": "Present (full screen)",
      "an.element": "Element animation", "an.pick": "Select an element to animate it.", "an.nothing": "Nothing on this page is animated yet.",
      "an.none": "None", "an.fade": "Fade", "an.rise": "Rise", "an.pop": "Pop", "an.wipe": "Wipe", "an.type": "Typewriter",
      "an.page": "This page", "an.dur": "Shows for", "an.tr": "Transition to this page",
      "an.tr.none": "None", "an.tr.fade": "Fade", "an.tr.slide": "Slide", "an.tr.push": "Push", "an.tr.zoom": "Zoom", "an.tr.morph": "Morph",
      "an.morphHint": "The previous page turns into this one: what both pages share moves, resizes and changes colour into place, a shape turns into another, the rest fades. Elements with their own entrance come in after the morph. Older orOS copies show a fade.",
      "an.play": "Play", "an.hint": "Animations, videos and moving GIFs play in Present, in video and in GIF. Pictures, PDF and print show the finished page.",
      "an.tab.in": "Enter", "an.tab.out": "Exit", "an.tab.em": "Emphasis", "an.dir": "Direction", "an.dir.l": "From the left", "an.dir.r": "From the right", "an.dir.u": "From above", "an.dir.d": "From below", "an.speed": "Speed", "an.by": "Text comes in", "an.by.el": "All at once", "an.by.line": "By line", "an.by.word": "By word", "an.by.char": "By letter", "an.t0": "Starts at (s)", "an.t1": "Leaves at (s)", "an.auto": "auto", "an.pageAnim": "Page animation", "an.pageAnimHint": "Every element on this page without its own entrance comes in this way, one after the other.", "fm.gif": "Moving GIF", "an.e.rise": "Rise", "an.e.pan": "Pan", "an.e.fade": "Fade", "an.e.pop": "Pop", "an.e.wipe": "Wipe", "an.e.blur": "Blur", "an.e.succession": "Succession", "an.e.breathe": "Breathe", "an.e.baseline": "Baseline", "an.e.drift": "Drift", "an.e.tectonic": "Tectonic", "an.e.tumble": "Tumble", "an.e.neon": "Neon", "an.e.scrapbook": "Scrapbook", "an.e.stomp": "Stomp", "an.e.block": "Block", "an.e.zoom": "Zoom", "an.e.flow": "Flow", "an.e.typewriter": "Typewriter", "an.e.ascend": "Ascend", "an.e.shift": "Shift", "an.e.merge": "Merge", "an.e.burst": "Burst", "an.e.bounce": "Bounce", "an.e.roll": "Roll", "an.e.skate": "Skate", "an.e.spread": "Spread", "an.e.clarify": "Clarify", "an.m.pulse": "Pulse", "an.m.wiggle": "Wiggle", "an.m.flicker": "Flicker", "an.m.rotate": "Rotate",
      "exp.video": "Video", "exp.gif": "GIF", "exp.videoHint": "A film of your pages with their animations, {s} seconds. It records in real time: keep this tab open.",
      "exp.gifHint": "A short looping animation for chats and posts, {s} seconds. Fewer colours than video.",
      "exp.videoWorking": "Recording the video: {s} of {t} s", "exp.gifWorking": "Making the GIF: {s} of {t} s",
      "src.k.photo": "Photos", "src.k.illus": "Illustrations", "src.k.icon": "Icons and clipart",
      "src.search": "Search free media", "src.go": "Search", "src.restricted": "Show licences with limits (no commercial use or no edits)",
      "src.intro": "Search millions of free photos, illustrations and icons from open libraries. What you add is saved with your design and works offline.",
      "src.none": "Nothing found. Try other words, in English too.", "src.searching": "Searching…", "src.more": "More results",
      "src.untitled": "Untitled", "src.limited": "Limits", "src.from": "Results from",
      "src.creditHint": "Each piece keeps its author and licence: see More › Credits.",
      "src.getting": "Downloading…", "src.added": "Added to your design", "src.fail": "This file could not be downloaded.",
      "src.tooBig": "This file is too large.", "src.offline": "Sources need an internet connection. Your designs still work offline.",
      "src.err.offline": "No connection to this library right now.", "src.err.rate": "Too many searches for now. Try again in a minute.",
      "src.err.key": "The key for this library was not accepted.", "src.err.server": "This library did not answer. Try another one.",
      "src.keys": "Pixabay and Pexels keys", "src.keysHint": "Both are free: make an account and copy your API key here. Keys stay on this device.",
      "src.getKey": "Get a key",
      "tpl.apply": "Use on this page", "tpl.hint": "A template replaces what is on the current page and is fitted to your size.",
      "tpl.confirm": "Replace this page with the template?",
      "el.shapes": "Shapes", "el.lines": "Lines", "el.icons": "Icons", "el.iconsSearch": "Search icons",
      "el.line": "Line", "el.arrow": "Arrow", "el.dashed": "Dashed line", "el.iconsNone": "No icon matches.",
      "el.all": "All", "el.iconsCredit": "Icons: Tabler Icons (MIT).",
      "txt.heading": "Add a heading", "txt.sub": "Add a subheading", "txt.body": "Add a little bit of body text",
      "txt.headingT": "Heading", "txt.subT": "Subheading", "txt.bodyT": "Body text",
      "txt.combos": "Styles", "txt.neon": "Neon", "txt.outline": "OUTLINE", "txt.curved": "Curved text", "txt.shadow": "Shadow", "txt.label": "Label",
      "up.add": "Upload an image", "up.hint": "Images stay on this device and sync with Vault Drive like your other files.",
      "up.none": "No uploads yet.", "up.used": "Images in your designs",
      "bg.colour": "Background colour", "bg.gradients": "Gradients", "bg.photo": "Use the selected photo as background",
      "bg.clearPhoto": "Remove background photo",
      "col.doc": "Colours in this design", "col.default": "Default colours", "col.custom": "Custom colour",
      "col.photo": "From your photos", "col.none": "No colour", "col.gradient": "Gradient", "col.solid": "Solid",
      "col.from": "From", "col.to": "To", "col.angle": "Angle", "col.oa": "Start opacity", "col.ob": "End opacity", "col.scrim": "Photo scrim (dark to see-through)",
      "fx.curve": "Curve", "fx.off": "Offset", "fx.dir": "Direction", "fx.blur": "Blur", "fx.alpha": "Transparency",
      "fx.color": "Colour", "fx.ol": "Outline with the effect", "fx.thick": "Thickness", "fx.pad": "Spread", "fx.round": "Roundness",
      "adj.bright": "Brightness", "adj.contrast": "Contrast", "adj.sat": "Saturation", "adj.warmth": "Warmth",
      "adj.tint": "Tint", "adj.fade": "Fade", "adj.sepia": "Sepia", "adj.vignette": "Vignette", "adj.blur": "Blur",
      "adj.sharpen": "Sharpen", "adj.reset": "Reset adjustments",
      "mask.none": "Original (rectangle)",
      "ctx.font": "Font", "ctx.size": "Font size", "ctx.colour": "Colour", "ctx.bold": "Bold", "ctx.italic": "Italic",
      "ctx.underline": "Underline", "ctx.caps": "Uppercase", "ctx.align": "Alignment", "ctx.spacing": "Spacing",
      "ctx.lh": "Line height", "ctx.tr": "Letter spacing", "ctx.effects": "Effects", "ctx.fill": "Fill",
      "ctx.stroke": "Border", "ctx.sw": "Border weight", "ctx.weight": "Weight", "ctx.round": "Roundness",
      "ctx.dashed": "Dashed", "ctx.start": "Start", "ctx.end": "End", "ctx.head.none": "None", "ctx.head.arrow": "Arrow",
      "ctx.head.dot": "Dot", "ctx.filters": "Filters", "ctx.adjust": "Adjust", "ctx.pfx": "Effects", "tab.pfx": "Photo effects", "pfx.shadow": "Shadow", "pfx.none": "None", "pfx.drop": "Drop shadow", "pfx.glow": "Glow", "pfx.color": "Colour", "pfx.op": "Opacity", "pfx.bl": "Blur", "pfx.d": "Distance", "pfx.ang": "Direction", "pfx.duo": "Duotone", "pfx.duoA": "Shadows", "pfx.duoB": "Highlights", "pfx.eb": "Blur edges", "pfx.frame": "Frame", "pfx.border": "Border", "pfx.polaroid": "Polaroid", "pfx.fw": "Width", "pfx.reset": "Remove the photo effects", "ctx.crop": "Crop", "ctx.flip": "Flip",
      "ctx.flipH": "Flip horizontal", "ctx.flipV": "Flip vertical", "ctx.mask": "Shape", "ctx.replace": "Replace", "ctx.editPic": "Edit in Photo Lab",
      "ep.done": "Picture updated from Photo Lab", "ep.gone": "That picture is no longer in the design.", "ep.missing": "The edited picture could not be opened.",
      "more.mockup": "Make a book mockup", "mk.making": "Sending the pages to Mockups…", "mk.fail": "The pages could not be sent to Mockups.",
      "np.done": "New design made from the mockup.",
      "nt.done": "New cover design from Mockups. The guides are seen only here: they never print or export.",
      "nt.guides": "Guides (seen only here)",
      "ctx.op": "Transparency", "ctx.position": "Position", "ctx.lock": "Lock", "ctx.unlock": "Unlock",
      "ctx.dup": "Duplicate", "ctx.del": "Delete", "ctx.bg": "Background", "ctx.hint": "Tap an element to edit it.", "unk.item": "Needs a newer orOS", "unk.doc": "This document needs a newer orOS. Update orOS to open it.",
      "ctx.n": "{n} selected", "ctx.colors": "Colours", "ctx.colorOne": "Change {c}", "ctx.colorsHint": "Pick a colour to change it everywhere in the selection.", "ctx.done": "Done", "ctx.edit": "Edit text",
      "grp.h": "Group", "grp.group": "Group", "grp.ungroup": "Ungroup", "cs.copy": "Copy style", "cs.pick": "Tap an element to give it this style.", "cs.done": "Style pasted.", "ly.h": "Layers", "ly.none": "This page has no elements yet.", "ly.text": "Text", "ly.video": "Video", "ly.photo": "Photo", "ly.shape": "Shape", "ly.icon": "Icon", "ly.line": "Line", "ly.table": "Table", "ly.chart": "Chart", "ly.drag": "Drag to move in front or behind", "ly.close": "Close group", "ly.open": "Open group", "ly.group": "Group of {n}", "ly.locked": "locked", "ly.hidden": "hidden", "ly.hint": "The top of the list is in front. Drag an element by its handle to move it; drop it between the elements of a group to put it in that group.",
      "pos.front": "Bring to front", "pos.fwd": "Bring forward", "pos.bwd": "Send backward", "pos.back": "Send to back",
      "pos.al": "Left", "pos.ac": "Centre", "pos.ar": "Right", "pos.at": "Top", "pos.am": "Middle", "pos.ab": "Bottom",
      "pos.layer": "Layer", "pos.align": "Align to page", "pos.alignSel": "Align selection", "pos.size": "Size and position",
      "pos.x": "X", "pos.y": "Y", "pos.w": "W", "pos.h": "H", "pos.rot": "Rotate",
      "crop.hint": "Drag the photo to move it inside its frame; pinch, scroll or use the slider to zoom.",
      "crop.zoom": "Zoom", "crop.reset": "Reset",
      "pg.add": "Add page", "pg.dup": "Duplicate page", "pg.del": "Delete page", "pg.left": "Move left", "pg.right": "Move right",
      "pg.n": "Page {n}", "pg.of": "Page {n} of {c}", "pg.lastOne": "A design keeps at least one page.",
      "pg.max": "A design can have at most {n} pages.",
      "exp.title": "Download", "exp.type": "File type", "exp.png": "PNG", "exp.jpg": "JPG", "exp.pdf": "PDF",
      "exp.pngHint": "Best for images with text or a transparent background.", "exp.jpgHint": "Smaller files for photos.", "exp.avif": "AVIF", "exp.avifHint": "The smallest files for the web, made on this device. Older programs may not open them.", "exp.cmyk": "JPG for print", "exp.cmykHint": "For the printer: CMYK in the Coated FOGRA39 profile (ISO Coated v2), which goes inside the file.",
      "exp.pdfHint": "For printing and sharing. Texts stay real text you can select and search, shapes and lines stay sharp; photos, icons, charts and effects a PDF can't hold become pictures.",
      "exp.pptx": "PPTX", "exp.pptxHint": "Open it in Canva (Create a design › Upload › this file), PowerPoint, Keynote or LibreOffice. Text, shapes, photos and lines stay editable; icons, special text effects and photo filters come as pictures.",
      "exp.pptxPics": "Saved. {n} elements went out as pictures so they keep their look.",
      "exp.size": "Size", "exp.scale1": "Normal ({w} × {h} px)", "exp.scale2": "Large ×2 ({w} × {h} px)", "exp.scale3": "Extra large ×3 ({w} × {h} px)",
      "exp.dpi150": "150 dpi (screen, home printer)", "exp.dpi300": "300 dpi (print shop)",
      "exp.transparent": "Transparent background", "exp.pages": "Pages", "exp.all": "All pages", "exp.cur": "Current page",
      "exp.go": "Download", "exp.working": "Preparing your file…", "exp.done": "Saved", "exp.fail": "The file could not be made.",
      "exp.zipNote": "Each page is saved as its own file.", "exp.credits": "This design uses work by others: keep the credits with it.",
      "pkg.done": "Package saved", "imp.done": "Design opened", "imp.newer": "This file was made by a newer orOS. Update orOS to open it.", "imp.bad": "This file cannot be opened. Atelier opens its own packages (.orosdesign), PowerPoint files (.pptx, for example from Canva), PDF files and pictures.", "imp.pdfDone": "Design opened from the PDF. Texts, pictures and the drawing behind them are separate elements.", "imp.pdfCut": "Design opened with the first {n} of {all} pages of the PDF.", "imp.pdfFail": "This PDF could not be read.",
      "imp.working": "Importing…", "imp.partial": "Design opened. {n} elements could not be brought over (charts, tables, video or missing pictures).",
      "imp.imgFail": "{n} images could not be restored.",
      "img.fail": "This file could not be read as an image.", "img.nofs": "The orOS disk is not available on this device.",
      "img.added": "Image added", "img.missing": "Syncing…",
      "credits.title": "Credits", "credits.none": "Everything in this design is yours or from the built-in library.",
      "credits.copy": "Copy credits", "credits.copied": "Credits copied",
      "resize.title": "Resize design", "resize.note": "Pick one or more sizes. Elements are placed again for each size: edges stay at the edges, bars and photos across the page stretch, nothing is distorted.",
      "resize.copies": "Keep this design, make a copy in each size", "resize.custom": "Custom size", "resize.w": "Width", "resize.h": "Height",
      "resize.go": "Resize ({n})", "resize.copy": "{name} · {size}", "resize.made": "{n} copies made.", "resize.open": "Open", "more.bulk": "Bulk create…",
      "more.recipes": "Automations…", "more.record": "Record an automation", "rc.short": "Automations", "rc.runSel": "Automation ({n})",
      "resize.current": "current", "resize.one": "Resizing this design itself works with one size at a time.", "resize.translate": "Also translate the copies (on this device)", "resize.goTr": "Translate ({n})", "resize.trMake": "Make the copies ({n})", "resize.copyLang": "{name} · {size} · {lang}", "resize.same": "same size", "resize.noText": "This design has no text to translate.", "resize.trFail": "Translation could not start.",
      "btn.cancel": "Cancel", "btn.ok": "OK", "btn.create": "Create", "btn.close": "Close", "btn.undo": "Undo",
      "btn.apply": "Apply", "btn.reset": "Reset", "btn.save": "Save",
      "toast.deleted": "Deleted", "toast.docDeleted": "Design deleted",
      "toast.save": "Storage is full: recent changes could not be saved on this device.",
      "toast.diskSave": "Recent changes could not be written to Files › Atelier yet. They are kept here and written at the next change.",
      "toast.diskRead": "Files that could not be read in Files › Atelier: {n}. They stay as they are.",
      "toast.diskOff": "The orOS disk cannot be read right now: designs are kept in this browser until the next start.",
      "toast.big": "This design is getting large ({n} KB). Large designs fill the storage every app shares.",
      "toast.locked": "This element is locked.", "toast.gone": "This design was deleted on another device.",
      "toast.fontFail": "The fonts could not be loaded.", "toast.maxItems": "A design can have at most {n} elements.",
      "toast.copied": "Copied", "toast.pasted": "Pasted",
      "el.data": "Tables and charts", "el.table": "Table", "el.dataHint": "Charts are drawn by the Spreadsheet's chart engine. Paste cells from Spreadsheet into the editor to fill a table or a chart.",
      "tb.edit": "Edit table", "tb.hint": "Type in the cells, or paste cells copied from Spreadsheet into a cell. Shift+Enter starts a new line in a cell.",
      "tb.cell": "Row {r}, column {c}", "tb.addRow": "+ Row", "tb.delRow": "− Row", "tb.addCol": "+ Column", "tb.delCol": "− Column",
      "tb.head": "Heading {n}", "tb.header": "Header row", "tb.firstCol": "First column in bold", "tb.banded": "Banded rows",
      "tb.lines": "Lines", "tb.ln.all": "All", "tb.ln.h": "Between rows", "tb.ln.none": "None", "tb.ln.box": "Outside only",
      "tb.widths": "Column widths", "tb.widthsHint": "Relative widths, one per column, for example 3, 1, 1. Empty: equal columns. The text shrinks when it does not fit a cell.",
      "tb.headColour": "Header colour", "tb.bandColour": "Band colour", "tb.lineColour": "Line colour",
      "ch.edit": "Edit chart", "ch.type": "Chart type", "ch.title": "Title", "ch.legend": "Show legend", "ch.preview": "Chart preview",
      "ch.hint": "The first row holds the series names, the first column the categories. Paste cells from Spreadsheet into a cell to fill the grid.",
      "ch.by": "Series in", "ch.by.auto": "Automatic", "ch.by.c": "Columns", "ch.by.r": "Rows",
      "ch.t.col": "Column chart", "ch.t.bar": "Bar chart", "ch.t.line": "Line chart", "ch.t.pie": "Pie chart", "ch.t.donut": "Donut chart", "ch.t.scatter": "Scatter chart",
      "ch.empty": "No numbers to show", "ch.series": "Series", "ch.other": "Other",
      "ch.s1": "This year", "ch.s2": "Last year", "ch.c1": "Spring", "ch.c2": "Summer", "ch.c3": "Autumn", "ch.c4": "Winter",
      "ch.bg": "Chart background", "ch.ink": "Text colour",
      "tl.all": "All", "tl.mine": "My templates", "tl.search": "Search templates", "tl.none": "No template matches.", "tl.count": "{n} templates", "tl.more": "Show all {n} templates",
      "exp.pdfFlat": "Whole pages as pictures (exact look, text can't be selected)",
      "exp.pdfPics": "Pictures and effects at",
      "exp.svg": "SVG", "exp.svgHint": "A vector file for Illustrator, Inkscape, Affinity or Figma: shapes stay editable paths, texts stay text in your fonts, pictures go inside the file. One file per page.",
      "ctx.svg": "SVG", "svg.copy": "Copy as SVG", "svg.save": "Download as SVG", "svg.copied": "Copied as SVG. Paste it into a vector app or a text file.",
      "svg.noClip": "Copying did not work here. Use Download as SVG.", "svg.none": "Nothing here can go into an SVG.",
      "imp.svgAs": "Open this SVG as", "imp.svgShapes": "Editable shapes", "imp.svgShapesHint": "Shapes, lines and texts you can change, point by point.",
      "imp.svgPic": "A picture", "imp.svgPicHint": "The drawing as one image, exactly as it looks.", "imp.svgFail": "This SVG could not be read as shapes, so it came in as a picture.", "imp.svgAdded": "{n} elements added from the SVG.", "imp.svgSome": "{n} elements added from the SVG; {m} could not be brought over (linked pictures, filters or masks).",
      "exp.web": "Web page", "exp.webHint": "A website made from your design: real text that search engines and screen readers read, every page one after the other, sized to any screen. You get a ZIP: upload what is inside to GitHub Pages, Netlify or your own server. No code runs in it.",
      "exp.webDone": "Saved. Unzip it and upload the files to any web host.",
      "ctx.link": "Link", "lnk.hint": "A web address, an e-mail (mailto:name@example.com), a phone (tel:+30…) or #p2 for page 2 of this design. It works in the web page and the PDF.",
      "lnk.ph": "https://…", "lnk.save": "Save link", "lnk.remove": "Remove link", "lnk.bad": "This is not a link that can be used.",
      "ctx.blend": "Blend", "bl.steps": "Steps", "bl.make": "Blend", "bl.update": "Update", "bl.release": "Release",
      "bl.hint": "Shapes in even steps from one shape to the other: place, size, outline and colours. Changed one of the two? Press Update.",
      "bl.gone": "One of the two shapes of this blend is gone. Release keeps the steps as plain shapes.",
      "bl.made": "{n} steps added", "bl.released": "The steps are now plain shapes", "bl.full": "This design has too many elements for a blend.",
      "dlg.rename": "Rename", "a11y.canvas": "Design canvas", "a11y.pages": "Pages",
      // designkit fx.js SHAPES names (a pack language translates them here)
      "shp.rect": "Square", "shp.rounded": "Rounded", "shp.circle": "Circle", "shp.triangle": "Triangle", "shp.rtriangle": "Right triangle", "shp.diamond": "Diamond", "shp.pentagon": "Pentagon", "shp.hexagon": "Hexagon", "shp.octagon": "Octagon", "shp.star": "Star", "shp.burst": "Badge", "shp.heart": "Heart", "shp.cross": "Cross", "shp.arrow": "Arrow", "shp.chevron": "Chevron", "shp.parallelogram": "Parallelogram", "shp.trapezoid": "Trapezoid", "shp.arch": "Arch", "shp.drop": "Drop", "shp.shield": "Shield", "shp.bubble": "Speech bubble",
      // designkit fx.js TEXT_FX names (a pack language translates them here)
      "tfx.none": "None", "tfx.shadow": "Shadow", "tfx.lift": "Lift", "tfx.hollow": "Hollow", "tfx.outline": "Outline", "tfx.splice": "Splice", "tfx.echo": "Echo", "tfx.glitch": "Glitch", "tfx.neon": "Neon", "tfx.background": "Background",
      // designkit fx.js FILTERS names (a pack language translates them here)
      "flt.none": "Original", "flt.vivid": "Vivid", "flt.warm": "Warm", "flt.cool": "Cool", "flt.aegean": "Aegean", "flt.summer": "Summer", "flt.mono": "Mono", "flt.noir": "Noir", "flt.sepia": "Sepia", "flt.vintage": "Vintage", "flt.faded": "Faded", "flt.drama": "Dramatic", "flt.soft": "Soft"
    },
    el: {
      "app.name": "Ατελιέ", "loading": "Φόρτωση γραμματοσειρών…",
      "home.make": "Τι θα φτιάξεις;", "home.templates": "Ξεκίνα από πρότυπο", "home.designs": "Τα σχέδιά σου",
      "home.custom": "Δικό σου μέγεθος", "home.import": "Εισαγωγή", "home.search": "Αναζήτηση σχεδίων",
      "home.count": "{n} σχέδια", "home.count1": "1 σχέδιο", "home.none": "Κανένα σχέδιο δεν ταιριάζει.",
      "home.empty": "Τα σχέδιά σου θα εμφανίζονται εδώ. Διάλεξε μέγεθος ή πρότυπο για να ξεκινήσεις.",
      "home.pages": "{n} σελίδες", "home.pages1": "1 σελίδα",
      "doc.untitled": "Σχέδιο χωρίς τίτλο", "doc.copy": "{name} (αντίγραφο)",
      "card.open": "Άνοιγμα", "card.rename": "Μετονομασία", "card.dup": "Διπλασιασμός", "card.asTpl": "Χρήση ως δικό μου πρότυπο", "card.noTpl": "Όχι πια δικό μου πρότυπο", "tpl.mineOn": "Μπήκε στα Δικά μου πρότυπα. Πάτα το εκεί για να ξεκινήσεις ένα νέο σχέδιο από αυτό.", "card.pkg": "Αποθήκευση ως πακέτο", "card.del": "Διαγραφή",
      "custom.title": "Δικό σου μέγεθος", "custom.w": "Πλάτος", "custom.h": "Ύψος", "custom.unit": "Μονάδες",
      "custom.px": "Pixels (οθόνη)", "custom.mm": "Χιλιοστά (εκτύπωση)", "custom.range": "Από {a} έως {b} {u}.",
      "ed.back": "Σχέδια", "ed.undo": "Αναίρεση", "ed.redo": "Επανάληψη", "ed.zin": "Μεγέθυνση", "ed.zout": "Σμίκρυνση",
      "ed.fit": "Προσαρμογή στην οθόνη", "ed.more": "Περισσότερα", "ed.export": "Λήψη", "ed.rename": "Μετονομασία σχεδίου",
      "more.resize": "Αλλαγή μεγέθους και μετάφραση…", "more.collage": "Κολάζ φωτογραφιών", "ctx.collage": "Κολάζ", "tab.collage": "Κολάζ φωτογραφιών", "more.pkg": "Αποθήκευση ως πακέτο (.orosdesign)", "more.sendTo": "Αποστολή σε…", "send.fail": "Η εικόνα δεν στάλθηκε.", "more.credits": "Αναφορές δημιουργών",
      "more.selall": "Επιλογή όλων", "more.copy": "Αντιγραφή", "more.paste": "Επικόλληση",
      "tab.templates": "Πρότυπα", "tab.elements": "Στοιχεία", "tab.text": "Κείμενο", "tab.uploads": "Μεταφορτώσεις",
      "tab.background": "Φόντο", "tab.colour": "Χρώμα", "tab.effects": "Εφέ", "tab.filters": "Φίλτρα",
      "tab.adjust": "Ρυθμίσεις", "tab.position": "Θέση", "tab.mask": "Σχήμα",
      "drawer.close": "Κλείσιμο πάνελ",
      "tab.sources": "Πηγές",
      "ctx.video": "Βίντεο", "tab.video": "Βίντεο", "vd.upload": "Προσθήκη βίντεο ή ήχου",
      "vd.working": "Διαβάζω το αρχείο…", "vd.added": "Το βίντεο προστέθηκε.", "vd.soundAdded": "Ο ήχος μπήκε σε αυτή τη σελίδα.",
      "vd.fail": "Το αρχείο δεν μπόρεσε να προστεθεί.", "vd.type": "Αυτό το αρχείο δεν είναι βίντεο ή ήχος που παίζει το Ατελιέ (MP4, WebM, MP3, M4A, OGG, WAV).",
      "vd.big": "Το αρχείο είναι πολύ μεγάλο (βίντεο έως 100 MB, ήχοι έως 30 MB).", "vd.long": "Το αρχείο είναι πολύ μεγάλο σε διάρκεια (έως 30 λεπτά).",
      "vd.pick": "Διάλεξε ένα βίντεο για να το αλλάξεις.", "vd.reading": "Διαβάζω το βίντεο…",
      "vd.missing": "Αυτό το βίντεο δεν έχει έρθει ακόμα σε αυτή τη συσκευή· θα έρθει με τον συγχρονισμό.",
      "vd.trim": "Κόψιμο", "vd.from": "Αρχή", "vd.to": "Τέλος", "vd.len": "Όλο το βίντεο διαρκεί {s}.",
      "vd.sound": "Ήχος", "vd.mute": "Χωρίς ήχο", "vd.vol": "Ένταση", "vd.playback": "Αναπαραγωγή", "vd.loop": "Ξαναπαίζει όταν τελειώσει",
      "vd.fitPage": "Η σελίδα να φαίνεται {s} δ. (όσο το βίντεο)", "vd.fitted": "Η σελίδα φαίνεται τώρα {s} δ.",
      "vd.hint": "Τα βίντεο παίζουν στην Αναπαραγωγή και στη Λήψη › Βίντεο (με τον ήχο τους). Οι εικόνες, το PDF, το PowerPoint και η παρουσίαση δείχνουν το πρώτο τους καρέ.",
      "vd.pageSound": "Ήχος σελίδας", "vd.noSound": "Αυτή η σελίδα δεν έχει ήχο.", "vd.addSound": "Πρόσθεσε ήχο",
      "vd.startAt": "Ξεκινά από", "vd.allPages": "Σε όλες τις σελίδες", "vd.allDone": "Όλες οι σελίδες έχουν τώρα αυτόν τον ήχο.",
      "vd.replace": "Αλλαγή", "vd.removeSound": "Αφαίρεση",
      "vd.soundHint": "Οι σελίδες με τον ίδιο ήχο τον συνεχίζουν χωρίς να ξεκινά από την αρχή. Παίζει στην Αναπαραγωγή, στην Παρουσίαση και στη Λήψη › Βίντεο.",
      "an.stop": "Διακοπή",
      "tab.brand": "Ταυτότητα", "col.brand": "Χρώματα ταυτότητας",
      "tab.ai": "AI", "ai.menu": "Γράψε με AI", "ai.cut": "Αφαίρεση φόντου", "ai.erase": "Μαγική γόμα", "ai.grab": "Μαγική λαβή", "ai.edit": "Μαγική επεξεργασία", "ai.expand": "Μαγική επέκταση", "ai.pics": "Εργαλεία εικόνας",
      "br.intro": "Τα χρώματα, οι γραμματοσειρές και τα λογότυπά σου, σε όλες τις συσκευές σου.", "br.edit": "Επεξεργασία", "br.done": "Τέλος",
      "br.colors": "Χρώματα", "br.pickEl": "Διάλεξε πρώτα ένα στοιχείο και μετά πάτα ένα χρώμα.", "br.remove": "Αφαίρεση",
      "br.noColors": "Δεν υπάρχουν ακόμα χρώματα ταυτότητας.", "br.addColor": "Προσθήκη χρώματος", "br.fromDesign": "Από αυτό το σχέδιο",
      "br.swIn": "Εισαγωγή swatches (.ase, .aco)", "br.swOut": "Αποθήκευση ως swatches (.ase)", "br.swGroup": "Χρώματα ταυτότητας", "br.swFile": "brand-colours",
      "br.swBad": "Αυτό δεν είναι αρχείο swatches της Adobe (.ase ή .aco).", "br.swFull": "Η ταυτότητα κρατά έως {n} χρώματα.", "br.swNothing": "Δεν υπάρχουν νέα χρώματα σε αυτό το αρχείο.",
      "br.added": "Προστέθηκαν {n} χρώματα.", "br.nothingNew": "Δεν υπάρχουν νέα χρώματα σε αυτό το σχέδιο.",
      "br.fonts": "Γραμματοσειρές", "br.slot.h": "Τίτλος", "br.slot.s": "Υπότιτλος", "br.slot.t": "Κείμενο",
      "br.notSet": "Δεν έχει οριστεί", "br.addText": "Πρόσθεσε κείμενο σε αυτή τη γραμματοσειρά", "br.useSel": "Από την επιλογή",
      "br.fontsHint": "Διάλεξε ένα κείμενο και πάτα \u00abΑπό την επιλογή\u00bb για να κρατήσεις τη γραμματοσειρά του. Το πάνελ Κείμενο θα χρησιμοποιεί αυτές τις γραμματοσειρές.",
      "br.logos": "Λογότυπα", "br.logo": "Λογότυπο", "br.addLogo": "Προσθήκη λογότυπου",
      "br.style": "Το στυλ μου", "br.styleNone": "Εδώ θα φαίνεται το στυλ των σχεδίων σου: οι γραμματοσειρές, τα μεγέθη και τα χρώματα που χρησιμοποιείς πιο συχνά.",
      "br.styleOf": "Στα σχέδιά σου τύπου {kind} ({n}): οι γραμματοσειρές, τα μεγέθη (% της μικρής πλευράς) και τα χρώματα που χρησιμοποιείς πιο συχνά.",
      "br.styleHint": "Ο Βοηθός χρησιμοποιεί αυτό το στυλ για νέα κείμενα. Πάτα ένα χρώμα για να το κρατήσεις στο brand kit.",
      "br.kind.square": "τετράγωνο", "br.kind.4:5": "4:5", "br.kind.9:16": "9:16 (story)", "br.kind.16:9": "16:9 (διαφάνεια)", "br.kind.A portrait": "A4 όρθιο", "br.kind.bookmark": "σελιδοδείκτης", "br.kind.banner": "banner",
      "tab.fonts": "Γραμματοσειρές", "fn.pick": "Διάλεξε ένα κείμενο για να αλλάξεις τη γραμματοσειρά του.", "fn.mine": "Οι γραμματοσειρές σου", "fn.cols": "Συλλογές", "fn.docCol": "Η συλλογή του σχεδίου (δείχνεται πρώτη)", "fn.docCol.none": "Καμία", "fn.notHere": "δεν έχει έρθει ακόμη σε αυτή τη συσκευή",
      "fn.offlineOk": "πάντα διαθέσιμη", "fn.inDesign": "σε αυτό το σχέδιο", "fn.more": "Περισσότερες γραμματοσειρές (Fontsource)",
      "fn.search": "Αναζήτηση γραμματοσειράς", "fn.greek": "Μόνο με ελληνικά γράμματα", "fn.hasGreek": "Ελληνικά",
      "fn.browse": "Δείξε όλες", "fn.loading": "Κατεβάζω τη γραμματοσειρά…", "fn.fail": "Η γραμματοσειρά δεν μπόρεσε να κατέβει.",
      "fn.offline": "Είσαι εκτός σύνδεσης: μπορείς να χρησιμοποιήσεις μόνο όσες γραμματοσειρές έχει ήδη η συσκευή.",
      "fn.hint": "Δωρεάν γραμματοσειρές με ανοιχτές άδειες. Μια γραμματοσειρά κατεβαίνει την πρώτη φορά που τη χρησιμοποιείς και μετά δουλεύει χωρίς σύνδεση σε αυτή τη συσκευή. Όσα γράμματα δεν έχει φαίνονται σε Sans.",
      "imp.file": "Από αρχεία (.pptx, .pdf, εικόνες, πακέτα ή ένα .zip τους)…", "imp.disk": "Από φάκελο στα Αρχεία…", "imp.diskTitle": "Εισαγωγή φακέλου από τα Αρχεία", "imp.diskUp": "Πάνω", "imp.diskGo": "Εισαγωγή", "imp.diskLooking": "Αναζήτηση σχεδίων…", "imp.diskFound": "{n} σχέδια (.orosdesign, .pptx) εδώ και στους φακέλους μέσα.", "imp.diskNone": "Κανένα σχέδιο (.orosdesign, .pptx) εδώ ή στους φακέλους μέσα.", "imp.many": "Εισήχθησαν {n} σχέδια", "imp.manyBad": "Εισήχθησαν {n} σχέδια· {bad} αρχεία δεν άνοιξαν", "imp.folder": "Από φάκελο αποσυμπιεσμένου πακέτου…", "imp.canva": "Από τον λογαριασμό σου στο Canva…",
      "home.select": "Επιλογή", "home.picked": "{n} επιλεγμένα", "home.fromCanva": "Από το Canva ({n})", "home.delSel": "Διαγραφή ({n})",
      "home.delAsk": "Να διαγραφούν {n} σχέδια;", "home.delOk": "Διαγραφή", "home.deleted": "Διαγράφηκαν {n} σχέδια.",
      "del.one": "Να διαγραφεί το «{name}»;", "del.files": "Διαγραφή και των αρχείων που δεν χρησιμοποιεί τίποτε άλλο (εικόνες, βίντεο, ήχοι): {n}",
      "del.filesHint": "Όσα αρχεία χρησιμοποιεί ακόμη άλλο σχέδιο, οι Διαφάνειες ή η Σελιδοποίηση μένουν. Τα αρχεία που διαγράφονται δεν επανέρχονται και το Vault Drive τα διαγράφει και από τις άλλες σου συσκευές.",
      "del.done": "Η διαγραφή έγινε. Διαγράφηκαν και αρχεία: {n}.",
      "fo.all": "Όλα", "fo.newShort": "Νέος φάκελος", "fo.new": "Νέος φάκελος", "fo.newMove": "Νέος φάκελος…", "fo.none": "Χωρίς φάκελο",
      "fo.move": "Μεταφορά ({n})", "fo.moveOne": "Μεταφορά σε φάκελο…", "fo.moved": "{n} μεταφέρθηκαν στο {f}.", "fo.movedOut": "{n} βγήκαν από τον φάκελό τους.",
      "fo.rename": "Μετονομασία φακέλου", "fo.delete": "Διαγραφή φακέλου", "fo.options": "Επιλογές φακέλου",
      "fo.delAsk": "Να διαγραφεί ο φάκελος «{f}»; Τα σχέδιά του μένουν και επιστρέφουν στα Όλα.", "fo.deleted": "Ο φάκελος «{f}» διαγράφηκε.",
      "fo.empty": "Ο φάκελος είναι άδειος. Χρησιμοποίησε Επιλογή › Μεταφορά ή το ⋯ ενός σχεδίου › Μεταφορά σε φάκελο.",
      "fm.h": "Αρχεία σε αυτή τη συσκευή", "fm.open": "Διαχείριση αρχείων…", "fm.short": "Αρχεία", "fm.title": "Εικόνες, βίντεο και ήχοι",
      "fm.hint": "Όλες οι εικόνες, τα βίντεο και οι ήχοι που ανέβασες ή εισήγαγες, πρώτα τα μεγαλύτερα. Όσα χρησιμοποιεί ακόμη κάποιο σχέδιο (εδώ, στις Διαφάνειες ή στη Σελιδοποίηση) δεν διαγράφονται· διάγραψε πρώτα εκείνα τα σχέδια.",
      "fm.count": "{n} αρχεία, {size} · {free} αχρησιμοποίητα", "fm.allFree": "Επιλογή όλων των αχρησιμοποίητων ({n})", "fm.del": "Διαγραφή {n} ({size})",
      "fm.ask": "Να διαγραφούν {n} αρχεία; Το Vault Drive τα διαγράφει και από τις άλλες σου συσκευές.", "fm.done": "Διαγράφηκαν {n} αρχεία.",
      "fm.inUse": "Σε χρήση", "fm.unused": "Δεν χρησιμοποιείται", "fm.picture": "Εικόνα", "fm.video": "Βίντεο",
      "fm.listing": "Διαβάζω τη λίστα των αρχείων…", "fm.reading": "Διαβάζω αρχεία… {i} από {n}",
      "fm.fail": "Δεν μπόρεσα να διαβάσω τα αρχεία ({why}). Κλείσε το παράθυρο και δοκίμασε ξανά· αν συνεχίσει, κάνε επανεκκίνηση του orOS.",
      "fm.nofs": "Ο δίσκος του orOS δεν είναι διαθέσιμος εδώ.", "fm.cantTell": "Δεν μπόρεσα να ελέγξω ποια αρχεία χρησιμοποιούνται, οπότε κανένα δεν διαγράφεται τώρα.",
      "cv.title": "Εισαγωγή από το Canva", "cv.intro": "Φέρε τα σχέδιά σου από το Canva με τη μία. Το καθένα εξάγεται από το Canva ως PowerPoint και ανοίγει εδώ ως νέο σχέδιο.",
      "cv.checking": "Ελέγχω τη σύνδεση…", "cv.off": "Αυτός ο relay του orOS δεν έχει ακόμη ρυθμισμένη σύνδεση με το Canva. Μπορείς πάντα να κατεβάσεις ένα σχέδιο από το Canva ως PowerPoint και να το ανοίξεις από Εισαγωγή › Από αρχείο.",
      "cv.connect": "Σύνδεση με το Canva", "cv.connectHint": "Ανοίγει ένα παράθυρο του Canva: συνδέσου και επίτρεψε την πρόσβαση στα σχέδιά σου. Το Ατελιέ μόνο τα διαβάζει· η σύνδεση με το Canva μένει σε αυτή τη συσκευή.",
      "cv.waiting": "Ολοκλήρωσε στο παράθυρο του Canva…", "cv.popup": "Το παράθυρο του Canva μπλοκαρίστηκε. Επίτρεψε τα αναδυόμενα για το orOS και ξαναδοκίμασε.",
      "cv.denied": "Το Canva δεν έδωσε πρόσβαση.", "cv.auth": "Η σύνδεση με το Canva έληξε. Συνδέσου ξανά.", "cv.rate": "Το Canva ζητά να πάμε πιο αργά. Ξαναδοκίμασε σε ένα λεπτό.",
      "cv.license": "Έχει επί πληρωμή περιεχόμενο του Canva που δεν εξάγεται.", "cv.approval": "Περιμένει έγκριση στην ομάδα σου στο Canva.", "cv.fail": "Το Canva δεν απάντησε ή δεν ήταν διαθέσιμο.",
      "cv.slow": "Το Canva άργησε πολύ να το ετοιμάσει.", "cv.again": "Δοκίμασε ξανά", "cv.relay": "Ο relay του orOS που μιλά με το Canva δεν απάντησε ({why}). Έλεγξε τη σύνδεσή σου και δοκίμασε ξανά.", "cv.big": "Το PowerPoint από το Canva ξεπερνά τα 60 MB.",
      "cv.net": "Δεν ήταν δυνατή η σύνδεση με το Canva.", "cv.said": "Το Canva απάντησε: {msg}", "cv.read": "Το PowerPoint από το Canva δεν διαβάστηκε: {msg}",
      "cv.retry": "Ξαναδοκίμασε όσα απέτυχαν", "cv.replace": "Αντικατάσταση σχεδίων που είχαν εισαχθεί πριν (χάνονται οι αλλαγές τους εδώ)",
      "cv.replaced": "Αντικαταστάθηκαν {n} παλαιότερα αντίγραφα.",
      "cv.search": "Αναζήτηση στα σχέδιά σου στο Canva", "cv.none": "Δεν βρέθηκαν σχέδια.", "cv.untitled": "Σχέδιο χωρίς τίτλο", "cv.pages": "{n} σελίδες", "cv.page1": "1 σελίδα", "cv.imported": "εισήχθη",
      "cv.all": "Επιλογή όλων", "cv.none.sel": "Καμία επιλογή", "cv.import": "Εισαγωγή {n}", "cv.disconnect": "Αποσύνδεση",
      "cv.working": "Εισαγωγή {i} από {n}…", "cv.stop": "Διακοπή", "cv.stopping": "Σταματάω μετά από αυτό το σχέδιο…",
      "cv.done": "Εισήχθησαν {n} σχέδια.", "cv.lost": "{n} στοιχεία δεν μεταφέρθηκαν.",
      "tab.animate": "Κίνηση", "ctx.animate": "Κίνηση", "more.present": "Παρουσίαση (πλήρης οθόνη)",
      "an.element": "Κίνηση στοιχείου", "an.pick": "Διάλεξε ένα στοιχείο για να του βάλεις κίνηση.", "an.nothing": "Τίποτα σε αυτή τη σελίδα δεν έχει ακόμη κίνηση.",
      "an.none": "Καμία", "an.fade": "Σβήσιμο", "an.rise": "Ανάδυση", "an.pop": "Αναπήδηση", "an.wipe": "Σάρωση", "an.type": "Γραφομηχανή",
      "an.page": "Αυτή η σελίδα", "an.dur": "Διάρκεια", "an.tr": "Μετάβαση σε αυτή τη σελίδα",
      "an.tr.none": "Καμία", "an.tr.fade": "Σβήσιμο", "an.tr.slide": "Ολίσθηση", "an.tr.push": "Ώθηση", "an.tr.zoom": "Ζουμ", "an.tr.morph": "Μεταμόρφωση",
      "an.morphHint": "Η προηγούμενη σελίδα γίνεται αυτή: ό,τι έχουν και οι δύο σελίδες μετακινείται, αλλάζει μέγεθος και χρώμα και πάει στη θέση του, ένα σχήμα γίνεται άλλο σχήμα, τα υπόλοιπα σβήνουν. Τα στοιχεία με δική τους είσοδο μπαίνουν μετά τη μεταμόρφωση. Παλαιότερες εκδόσεις του orOS δείχνουν σβήσιμο.",
      "an.play": "Αναπαραγωγή", "an.hint": "Οι κινήσεις, τα βίντεο και τα κινούμενα GIF παίζουν στην Παρουσίαση, στο βίντεο και στο GIF. Οι εικόνες, το PDF και η εκτύπωση δείχνουν την τελική σελίδα.",
      "an.tab.in": "Είσοδος", "an.tab.out": "Έξοδος", "an.tab.em": "Έμφαση", "an.dir": "Κατεύθυνση", "an.dir.l": "Από αριστερά", "an.dir.r": "Από δεξιά", "an.dir.u": "Από πάνω", "an.dir.d": "Από κάτω", "an.speed": "Ταχύτητα", "an.by": "Το κείμενο μπαίνει", "an.by.el": "Όλο μαζί", "an.by.line": "Ανά γραμμή", "an.by.word": "Ανά λέξη", "an.by.char": "Ανά γράμμα", "an.t0": "Ξεκινά στο (δευτ.)", "an.t1": "Φεύγει στο (δευτ.)", "an.auto": "αυτόματα", "an.pageAnim": "Κίνηση σελίδας", "an.pageAnimHint": "Κάθε στοιχείο της σελίδας χωρίς δική του είσοδο μπαίνει έτσι, το ένα μετά το άλλο.", "fm.gif": "Κινούμενο GIF", "an.e.rise": "Ανάδυση", "an.e.pan": "Πανοραμική", "an.e.fade": "Σβήσιμο", "an.e.pop": "Αναπήδηση", "an.e.wipe": "Σάρωση", "an.e.blur": "Θόλωμα", "an.e.succession": "Διαδοχή", "an.e.breathe": "Ανάσα", "an.e.baseline": "Γραμμή βάσης", "an.e.drift": "Παράσυρση", "an.e.tectonic": "Τεκτονική", "an.e.tumble": "Τούμπα", "an.e.neon": "Νέον", "an.e.scrapbook": "Λεύκωμα", "an.e.stomp": "Πάτημα", "an.e.block": "Μπλοκ", "an.e.zoom": "Ζουμ", "an.e.flow": "Ροή", "an.e.typewriter": "Γραφομηχανή", "an.e.ascend": "Άνοδος", "an.e.shift": "Μετάθεση", "an.e.merge": "Συγχώνευση", "an.e.burst": "Έκρηξη", "an.e.bounce": "Χοροπηδητό", "an.e.roll": "Κύλιση", "an.e.skate": "Πατινάζ", "an.e.spread": "Άπλωμα", "an.e.clarify": "Καθάρισμα", "an.m.pulse": "Παλμός", "an.m.wiggle": "Κούνημα", "an.m.flicker": "Τρεμόπαιγμα", "an.m.rotate": "Περιστροφή",
      "exp.video": "Βίντεο", "exp.gif": "GIF", "exp.videoHint": "Ταινία με τις σελίδες σου και τις κινήσεις τους, {s} δευτερόλεπτα. Γράφεται σε πραγματικό χρόνο: κράτα αυτή την καρτέλα ανοιχτή.",
      "exp.gifHint": "Σύντομο κινούμενο που επαναλαμβάνεται, για συνομιλίες και αναρτήσεις, {s} δευτερόλεπτα. Λιγότερα χρώματα από το βίντεο.",
      "exp.videoWorking": "Γράφω το βίντεο: {s} από {t} δευτ.", "exp.gifWorking": "Φτιάχνω το GIF: {s} από {t} δευτ.",
      "src.k.photo": "Φωτογραφίες", "src.k.illus": "Εικονογραφήσεις", "src.k.icon": "Εικονίδια και clipart",
      "src.search": "Αναζήτηση ελεύθερων αρχείων", "src.go": "Αναζήτηση", "src.restricted": "Εμφάνιση αδειών με περιορισμούς (όχι εμπορική χρήση ή όχι αλλαγές)",
      "src.intro": "Ψάξε σε εκατομμύρια ελεύθερες φωτογραφίες, εικονογραφήσεις και εικονίδια από ανοιχτές βιβλιοθήκες. Ό,τι προσθέτεις αποθηκεύεται με το σχέδιο και δουλεύει και χωρίς σύνδεση.",
      "src.none": "Δεν βρέθηκε κάτι. Δοκίμασε άλλες λέξεις, και στα αγγλικά.", "src.searching": "Αναζήτηση…", "src.more": "Περισσότερα",
      "src.untitled": "Χωρίς τίτλο", "src.limited": "Όροι", "src.from": "Αποτελέσματα από",
      "src.creditHint": "Κάθε κομμάτι κρατά δημιουργό και άδεια: δες Περισσότερα › Αναφορές δημιουργών.",
      "src.getting": "Λήψη…", "src.added": "Προστέθηκε στο σχέδιο", "src.fail": "Το αρχείο δεν κατέβηκε.",
      "src.tooBig": "Το αρχείο είναι πολύ μεγάλο.", "src.offline": "Οι πηγές θέλουν σύνδεση στο internet. Τα σχέδιά σου δουλεύουν και χωρίς.",
      "src.err.offline": "Δεν υπάρχει σύνδεση με αυτή τη βιβλιοθήκη τώρα.", "src.err.rate": "Πολλές αναζητήσεις για την ώρα. Δοκίμασε σε ένα λεπτό.",
      "src.err.key": "Το κλειδί για αυτή τη βιβλιοθήκη δεν έγινε δεκτό.", "src.err.server": "Η βιβλιοθήκη δεν απάντησε. Δοκίμασε άλλη.",
      "src.keys": "Κλειδιά Pixabay και Pexels", "src.keysHint": "Είναι δωρεάν: φτιάξε λογαριασμό και αντέγραψε εδώ το API key σου. Τα κλειδιά μένουν σε αυτή τη συσκευή.",
      "src.getKey": "Πάρε κλειδί",
      "tpl.apply": "Χρήση σε αυτή τη σελίδα", "tpl.hint": "Το πρότυπο αντικαθιστά ό,τι έχει η τρέχουσα σελίδα και προσαρμόζεται στο μέγεθός σου.",
      "tpl.confirm": "Να αντικατασταθεί η σελίδα με το πρότυπο;",
      "el.shapes": "Σχήματα", "el.lines": "Γραμμές", "el.icons": "Εικονίδια", "el.iconsSearch": "Αναζήτηση εικονιδίων",
      "el.line": "Γραμμή", "el.arrow": "Βέλος", "el.dashed": "Διακεκομμένη", "el.iconsNone": "Κανένα εικονίδιο δεν ταιριάζει.",
      "el.all": "Όλα", "el.iconsCredit": "Εικονίδια: Tabler Icons (MIT).",
      "txt.heading": "Πρόσθεσε τίτλο", "txt.sub": "Πρόσθεσε υπότιτλο", "txt.body": "Πρόσθεσε λίγο κείμενο",
      "txt.headingT": "Τίτλος", "txt.subT": "Υπότιτλος", "txt.bodyT": "Κείμενο",
      "txt.combos": "Στυλ", "txt.neon": "Νέον", "txt.outline": "ΠΕΡΙΓΡΑΜΜΑ", "txt.curved": "Κυρτό κείμενο", "txt.shadow": "Σκιά", "txt.label": "Ετικέτα",
      "up.add": "Μεταφόρτωση εικόνας", "up.hint": "Οι εικόνες μένουν σε αυτή τη συσκευή και συγχρονίζονται με το Vault Drive όπως τα άλλα σου αρχεία.",
      "up.none": "Δεν υπάρχουν μεταφορτώσεις ακόμα.", "up.used": "Εικόνες στα σχέδιά σου",
      "bg.colour": "Χρώμα φόντου", "bg.gradients": "Διαβαθμίσεις", "bg.photo": "Η επιλεγμένη φωτογραφία ως φόντο",
      "bg.clearPhoto": "Αφαίρεση φωτογραφίας φόντου",
      "col.doc": "Χρώματα του σχεδίου", "col.default": "Βασικά χρώματα", "col.custom": "Δικό σου χρώμα",
      "col.photo": "Από τις φωτογραφίες σου", "col.none": "Χωρίς χρώμα", "col.gradient": "Διαβάθμιση", "col.solid": "Μονόχρωμο",
      "col.from": "Από", "col.to": "Προς", "col.angle": "Γωνία", "col.oa": "Αδιαφάνεια αρχής", "col.ob": "Αδιαφάνεια τέλους", "col.scrim": "Σκίαση φωτογραφίας (σκούρο προς διάφανο)",
      "fx.curve": "Καμπύλη", "fx.off": "Απόσταση", "fx.dir": "Κατεύθυνση", "fx.blur": "Θόλωμα", "fx.alpha": "Διαφάνεια",
      "fx.color": "Χρώμα", "fx.ol": "Περίγραμμα μαζί με το εφέ", "fx.thick": "Πάχος", "fx.pad": "Άπλωμα", "fx.round": "Στρογγύλεμα",
      "adj.bright": "Φωτεινότητα", "adj.contrast": "Αντίθεση", "adj.sat": "Κορεσμός", "adj.warmth": "Θερμότητα",
      "adj.tint": "Απόχρωση", "adj.fade": "Ξεθώριασμα", "adj.sepia": "Σέπια", "adj.vignette": "Βινιέτα", "adj.blur": "Θόλωμα",
      "adj.sharpen": "Όξυνση", "adj.reset": "Επαναφορά ρυθμίσεων",
      "mask.none": "Αρχικό (ορθογώνιο)",
      "ctx.font": "Γραμματοσειρά", "ctx.size": "Μέγεθος γραμμάτων", "ctx.colour": "Χρώμα", "ctx.bold": "Έντονα", "ctx.italic": "Πλάγια",
      "ctx.underline": "Υπογράμμιση", "ctx.caps": "Κεφαλαία", "ctx.align": "Στοίχιση", "ctx.spacing": "Αποστάσεις",
      "ctx.lh": "Διάστιχο", "ctx.tr": "Αραίωση γραμμάτων", "ctx.effects": "Εφέ", "ctx.fill": "Γέμισμα",
      "ctx.stroke": "Περίγραμμα", "ctx.sw": "Πάχος περιγράμματος", "ctx.weight": "Πάχος", "ctx.round": "Στρογγύλεμα",
      "ctx.dashed": "Διακεκομμένη", "ctx.start": "Αρχή", "ctx.end": "Τέλος", "ctx.head.none": "Τίποτα", "ctx.head.arrow": "Βέλος",
      "ctx.head.dot": "Τελεία", "ctx.filters": "Φίλτρα", "ctx.adjust": "Ρυθμίσεις", "ctx.pfx": "Εφέ", "tab.pfx": "Εφέ φωτογραφίας", "pfx.shadow": "Σκιά", "pfx.none": "Καμία", "pfx.drop": "Πτώση σκιάς", "pfx.glow": "Λάμψη", "pfx.color": "Χρώμα", "pfx.op": "Αδιαφάνεια", "pfx.bl": "Θόλωμα", "pfx.d": "Απόσταση", "pfx.ang": "Κατεύθυνση", "pfx.duo": "Duotone", "pfx.duoA": "Σκιές", "pfx.duoB": "Φωτεινά", "pfx.eb": "Θόλωμα άκρων", "pfx.frame": "Κορνίζα", "pfx.border": "Περίγραμμα", "pfx.polaroid": "Polaroid", "pfx.fw": "Πάχος", "pfx.reset": "Αφαίρεση των εφέ φωτογραφίας", "ctx.crop": "Περικοπή", "ctx.flip": "Αναστροφή",
      "ctx.flipH": "Οριζόντια αναστροφή", "ctx.flipV": "Κάθετη αναστροφή", "ctx.mask": "Σχήμα", "ctx.replace": "Αντικατάσταση", "ctx.editPic": "Επεξεργασία στο Εργαστήριο εικόνας",
      "ep.done": "Η εικόνα ενημερώθηκε από το Εργαστήριο εικόνας", "ep.gone": "Αυτή η εικόνα δεν υπάρχει πια στο σχέδιο.", "ep.missing": "Η επεξεργασμένη εικόνα δεν άνοιξε.",
      "more.mockup": "Φτιάξε μακέτα βιβλίου", "mk.making": "Στέλνω τις σελίδες στις Μακέτες…", "mk.fail": "Οι σελίδες δεν στάλθηκαν στις Μακέτες.",
      "np.done": "Έγινε νέο σχέδιο από τη μακέτα.",
      "nt.done": "Νέο σχέδιο εξωφύλλου από τις Μακέτες. Οι οδηγοί φαίνονται μόνο εδώ: δεν τυπώνονται ούτε εξάγονται.",
      "nt.guides": "Οδηγοί (φαίνονται μόνο εδώ)",
      "ctx.op": "Διαφάνεια", "ctx.position": "Θέση", "ctx.lock": "Κλείδωμα", "ctx.unlock": "Ξεκλείδωμα",
      "ctx.dup": "Διπλασιασμός", "ctx.del": "Διαγραφή", "ctx.bg": "Φόντο", "ctx.hint": "Πάτα ένα στοιχείο για να το αλλάξεις.", "unk.item": "Χρειάζεται νεότερο orOS", "unk.doc": "Αυτό το έγγραφο χρειάζεται νεότερο orOS. Ενημέρωσε το orOS για να το ανοίξεις.",
      "ctx.n": "{n} επιλεγμένα", "ctx.colors": "Χρώματα", "ctx.colorOne": "Αλλαγή του {c}", "ctx.colorsHint": "Διάλεξε ένα χρώμα για να αλλάξει παντού στην επιλογή.", "ctx.done": "Τέλος", "ctx.edit": "Επεξεργασία κειμένου",
      "grp.h": "Ομάδα", "grp.group": "Ομαδοποίηση", "grp.ungroup": "Κατάργηση ομάδας", "cs.copy": "Αντιγραφή στυλ", "cs.pick": "Πάτα ένα στοιχείο για να του δώσεις αυτό το στυλ.", "cs.done": "Το στυλ μπήκε.", "ly.h": "Επίπεδα", "ly.none": "Η σελίδα δεν έχει ακόμα στοιχεία.", "ly.text": "Κείμενο", "ly.video": "Βίντεο", "ly.photo": "Φωτογραφία", "ly.shape": "Σχήμα", "ly.icon": "Εικονίδιο", "ly.line": "Γραμμή", "ly.table": "Πίνακας", "ly.chart": "Γράφημα", "ly.drag": "Σύρε για να το φέρεις μπροστά ή πίσω", "ly.close": "Κλείσιμο ομάδας", "ly.open": "Άνοιγμα ομάδας", "ly.group": "Ομάδα {n} στοιχείων", "ly.locked": "κλειδωμένο", "ly.hidden": "κρυφό", "ly.hint": "Η κορυφή της λίστας είναι μπροστά. Σύρε ένα στοιχείο από τη λαβή του για να το μετακινήσεις· άφησέ το ανάμεσα στα στοιχεία μιας ομάδας για να μπει σε αυτή.",
      "pos.front": "Μπροστά απ' όλα", "pos.fwd": "Ένα μπροστά", "pos.bwd": "Ένα πίσω", "pos.back": "Πίσω απ' όλα",
      "pos.al": "Αριστερά", "pos.ac": "Κέντρο", "pos.ar": "Δεξιά", "pos.at": "Πάνω", "pos.am": "Μέση", "pos.ab": "Κάτω",
      "pos.layer": "Στρώση", "pos.align": "Στοίχιση στη σελίδα", "pos.alignSel": "Στοίχιση επιλογής", "pos.size": "Μέγεθος και θέση",
      "pos.x": "X", "pos.y": "Y", "pos.w": "Π", "pos.h": "Υ", "pos.rot": "Περιστροφή",
      "crop.hint": "Σύρε τη φωτογραφία για να τη μετακινήσεις μέσα στο πλαίσιο· τσίμπημα, ροδέλα ή ο ολισθητής για ζουμ.",
      "crop.zoom": "Ζουμ", "crop.reset": "Επαναφορά",
      "pg.add": "Νέα σελίδα", "pg.dup": "Διπλασιασμός σελίδας", "pg.del": "Διαγραφή σελίδας", "pg.left": "Μετακίνηση αριστερά", "pg.right": "Μετακίνηση δεξιά",
      "pg.n": "Σελίδα {n}", "pg.of": "Σελίδα {n} από {c}", "pg.lastOne": "Ένα σχέδιο κρατά τουλάχιστον μία σελίδα.",
      "pg.max": "Ένα σχέδιο έχει το πολύ {n} σελίδες.",
      "exp.title": "Λήψη", "exp.type": "Τύπος αρχείου", "exp.png": "PNG", "exp.jpg": "JPG", "exp.pdf": "PDF",
      "exp.pngHint": "Το καλύτερο για εικόνες με κείμενο ή διάφανο φόντο.", "exp.jpgHint": "Μικρότερα αρχεία για φωτογραφίες.", "exp.avif": "AVIF", "exp.avifHint": "Τα μικρότερα αρχεία για το web, φτιαγμένα σε αυτή τη συσκευή. Παλιότερα προγράμματα μπορεί να μην τα ανοίγουν.", "exp.cmyk": "JPG για εκτύπωση", "exp.cmykHint": "Για το τυπογραφείο: CMYK με το προφίλ Coated FOGRA39 (ISO Coated v2), που μπαίνει μέσα στο αρχείο.",
      "exp.pdfHint": "Για εκτύπωση και κοινοποίηση. Τα κείμενα μένουν πραγματικό κείμενο που επιλέγεται και αναζητείται, σχήματα και γραμμές μένουν καθαρά· φωτογραφίες, εικονίδια, γραφήματα και εφέ που δεν χωρούν σε PDF γίνονται εικόνες.",
      "exp.pptx": "PPTX", "exp.pptxHint": "Άνοιξέ το στο Canva (Δημιουργία σχεδίου › Μεταφόρτωση › αυτό το αρχείο), στο PowerPoint, στο Keynote ή στο LibreOffice. Κείμενα, σχήματα, φωτογραφίες και γραμμές μένουν επεξεργάσιμα· εικονίδια, ειδικά εφέ κειμένου και φίλτρα φωτογραφιών έρχονται ως εικόνες.",
      "exp.pptxPics": "Αποθηκεύτηκε. {n} στοιχεία βγήκαν ως εικόνες για να κρατήσουν την εμφάνισή τους.",
      "exp.size": "Μέγεθος", "exp.scale1": "Κανονικό ({w} × {h} px)", "exp.scale2": "Μεγάλο ×2 ({w} × {h} px)", "exp.scale3": "Πολύ μεγάλο ×3 ({w} × {h} px)",
      "exp.dpi150": "150 dpi (οθόνη, εκτυπωτής σπιτιού)", "exp.dpi300": "300 dpi (τυπογραφείο)",
      "exp.transparent": "Διάφανο φόντο", "exp.pages": "Σελίδες", "exp.all": "Όλες οι σελίδες", "exp.cur": "Τρέχουσα σελίδα",
      "exp.go": "Λήψη", "exp.working": "Ετοιμάζω το αρχείο σου…", "exp.done": "Αποθηκεύτηκε", "exp.fail": "Το αρχείο δεν μπόρεσε να φτιαχτεί.",
      "exp.zipNote": "Κάθε σελίδα αποθηκεύεται ως ξεχωριστό αρχείο.", "exp.credits": "Το σχέδιο χρησιμοποιεί έργα άλλων: κράτα τις αναφορές μαζί του.",
      "pkg.done": "Το πακέτο αποθηκεύτηκε", "imp.done": "Το σχέδιο άνοιξε", "imp.newer": "Το αρχείο φτιάχτηκε από νεότερο orOS. Ενημέρωσε το orOS για να το ανοίξεις.", "imp.bad": "Αυτό το αρχείο δεν ανοίγει. Το Ατελιέ ανοίγει τα δικά του πακέτα (.orosdesign), αρχεία PowerPoint (.pptx, π.χ. από το Canva), αρχεία PDF και εικόνες.", "imp.pdfDone": "Το σχέδιο άνοιξε από το PDF. Κείμενα, εικόνες και το σχέδιο πίσω τους είναι ξεχωριστά στοιχεία.", "imp.pdfCut": "Το σχέδιο άνοιξε με τις πρώτες {n} από τις {all} σελίδες του PDF.", "imp.pdfFail": "Αυτό το PDF δεν διαβάστηκε.",
      "imp.working": "Εισαγωγή…", "imp.partial": "Το σχέδιο άνοιξε. {n} στοιχεία δεν μεταφέρθηκαν (γραφήματα, πίνακες, βίντεο ή εικόνες που λείπουν).",
      "imp.imgFail": "{n} εικόνες δεν επανήλθαν.",
      "img.fail": "Αυτό το αρχείο δεν διαβάζεται ως εικόνα.", "img.nofs": "Ο δίσκος του orOS δεν είναι διαθέσιμος σε αυτή τη συσκευή.",
      "img.added": "Η εικόνα προστέθηκε", "img.missing": "Συγχρονίζεται…",
      "credits.title": "Αναφορές δημιουργών", "credits.none": "Όλα σε αυτό το σχέδιο είναι δικά σου ή από την ενσωματωμένη βιβλιοθήκη.",
      "credits.copy": "Αντιγραφή αναφορών", "credits.copied": "Οι αναφορές αντιγράφηκαν",
      "resize.title": "Αλλαγή μεγέθους", "resize.note": "Διάλεξε ένα ή περισσότερα μεγέθη. Τα στοιχεία τοποθετούνται ξανά για κάθε μέγεθος: ό,τι είναι στις άκρες μένει στις άκρες, οι μπάρες και οι φωτογραφίες που πιάνουν όλη τη σελίδα απλώνονται, τίποτα δεν παραμορφώνεται.",
      "resize.copies": "Κράτα αυτό το σχέδιο και φτιάξε αντίγραφο σε κάθε μέγεθος", "resize.custom": "Δικό σου μέγεθος", "resize.w": "Πλάτος", "resize.h": "Ύψος",
      "resize.go": "Αλλαγή μεγέθους ({n})", "resize.copy": "{name} · {size}", "resize.made": "Φτιάχτηκαν {n} αντίγραφα.", "resize.open": "Άνοιγμα", "more.bulk": "Μαζική δημιουργία…",
      "more.recipes": "Αυτοματισμοί…", "more.record": "Εγγραφή αυτοματισμού", "rc.short": "Αυτοματισμοί", "rc.runSel": "Αυτοματισμός ({n})",
      "resize.current": "τρέχον", "resize.one": "Η αλλαγή μεγέθους του ίδιου του σχεδίου γίνεται με ένα μέγεθος τη φορά.", "resize.translate": "Μετάφρασε και τα αντίγραφα (σε αυτή τη συσκευή)", "resize.goTr": "Μετάφραση ({n})", "resize.trMake": "Φτιάξε τα αντίγραφα ({n})", "resize.copyLang": "{name} · {size} · {lang}", "resize.same": "ίδιο μέγεθος", "resize.noText": "Αυτό το σχέδιο δεν έχει κείμενο για μετάφραση.", "resize.trFail": "Η μετάφραση δεν μπόρεσε να ξεκινήσει.",
      "btn.cancel": "Άκυρο", "btn.ok": "OK", "btn.create": "Δημιουργία", "btn.close": "Κλείσιμο", "btn.undo": "Αναίρεση",
      "btn.apply": "Εφαρμογή", "btn.reset": "Επαναφορά", "btn.save": "Αποθήκευση",
      "toast.deleted": "Διαγράφηκε", "toast.docDeleted": "Το σχέδιο διαγράφηκε",
      "toast.save": "Ο χώρος γέμισε: οι τελευταίες αλλαγές δεν αποθηκεύτηκαν σε αυτή τη συσκευή.",
      "toast.diskSave": "Οι τελευταίες αλλαγές δεν γράφτηκαν ακόμη στα Αρχεία › Atelier. Κρατιούνται εδώ και γράφονται με την επόμενη αλλαγή.",
      "toast.diskRead": "Αρχεία που δεν διαβάστηκαν στα Αρχεία › Atelier: {n}. Μένουν όπως είναι.",
      "toast.diskOff": "Ο δίσκος του orOS δεν διαβάζεται τώρα: τα σχέδια μένουν σε αυτόν τον browser μέχρι την επόμενη εκκίνηση.",
      "toast.big": "Το σχέδιο μεγαλώνει ({n} KB). Τα μεγάλα σχέδια γεμίζουν τον χώρο που μοιράζονται όλες οι εφαρμογές.",
      "toast.locked": "Αυτό το στοιχείο είναι κλειδωμένο.", "toast.gone": "Αυτό το σχέδιο διαγράφηκε σε άλλη συσκευή.",
      "toast.fontFail": "Οι γραμματοσειρές δεν φόρτωσαν.", "toast.maxItems": "Ένα σχέδιο έχει το πολύ {n} στοιχεία.",
      "toast.copied": "Αντιγράφηκε", "toast.pasted": "Επικολλήθηκε",
      "el.data": "Πίνακες και γραφήματα", "el.table": "Πίνακας", "el.dataHint": "Τα γραφήματα τα σχεδιάζει η μηχανή γραφημάτων του Υπολογιστικού φύλλου. Επικόλλησε κελιά από το Υπολογιστικό φύλλο στον επεξεργαστή για να γεμίσεις πίνακα ή γράφημα.",
      "tb.edit": "Επεξεργασία πίνακα", "tb.hint": "Γράψε στα κελιά ή επικόλλησε σε ένα κελί κελιά που αντέγραψες από το Υπολογιστικό φύλλο. Το Shift+Enter αλλάζει γραμμή μέσα στο κελί.",
      "tb.cell": "Γραμμή {r}, στήλη {c}", "tb.addRow": "+ Γραμμή", "tb.delRow": "− Γραμμή", "tb.addCol": "+ Στήλη", "tb.delCol": "− Στήλη",
      "tb.head": "Επικεφαλίδα {n}", "tb.header": "Γραμμή επικεφαλίδας", "tb.firstCol": "Πρώτη στήλη με έντονα", "tb.banded": "Εναλλασσόμενες γραμμές",
      "tb.lines": "Γραμμές", "tb.ln.all": "Όλες", "tb.ln.h": "Ανάμεσα στις σειρές", "tb.ln.none": "Καμία", "tb.ln.box": "Μόνο γύρω γύρω",
      "tb.widths": "Πλάτη στηλών", "tb.widthsHint": "Σχετικά πλάτη, ένα για κάθε στήλη, π.χ. 3, 1, 1. Κενό: ίσες στήλες. Το κείμενο μικραίνει όταν δεν χωράει σε ένα κελί.",
      "tb.headColour": "Χρώμα επικεφαλίδας", "tb.bandColour": "Χρώμα εναλλαγής", "tb.lineColour": "Χρώμα γραμμών",
      "ch.edit": "Επεξεργασία γραφήματος", "ch.type": "Είδος γραφήματος", "ch.title": "Τίτλος", "ch.legend": "Υπόμνημα", "ch.preview": "Προεπισκόπηση γραφήματος",
      "ch.hint": "Η πρώτη γραμμή έχει τα ονόματα των σειρών, η πρώτη στήλη τις κατηγορίες. Επικόλλησε κελιά από το Υπολογιστικό φύλλο σε ένα κελί για να γεμίσει το πλέγμα.",
      "ch.by": "Σειρές σε", "ch.by.auto": "Αυτόματα", "ch.by.c": "Στήλες", "ch.by.r": "Γραμμές",
      "ch.t.col": "Γράφημα στηλών", "ch.t.bar": "Γράφημα ράβδων", "ch.t.line": "Γράφημα γραμμής", "ch.t.pie": "Γράφημα πίτας", "ch.t.donut": "Γράφημα δακτυλίου", "ch.t.scatter": "Γράφημα διασποράς",
      "ch.empty": "Δεν υπάρχουν αριθμοί", "ch.series": "Σειρά", "ch.other": "Άλλα",
      "ch.s1": "Φέτος", "ch.s2": "Πέρσι", "ch.c1": "Άνοιξη", "ch.c2": "Καλοκαίρι", "ch.c3": "Φθινόπωρο", "ch.c4": "Χειμώνας",
      "ch.bg": "Φόντο γραφήματος", "ch.ink": "Χρώμα κειμένου",
      "tl.all": "Όλα", "tl.mine": "Δικά μου πρότυπα", "tl.search": "Αναζήτηση προτύπων", "tl.none": "Κανένα πρότυπο δεν ταιριάζει.", "tl.count": "{n} πρότυπα", "tl.more": "Όλα τα πρότυπα ({n})",
      "exp.pdfFlat": "Ολόκληρες σελίδες ως εικόνες (ακριβής εμφάνιση, το κείμενο δεν επιλέγεται)",
      "exp.pdfPics": "Εικόνες και εφέ σε",
      "exp.svg": "SVG", "exp.svgHint": "Ένα αρχείο vector για Illustrator, Inkscape, Affinity ή Figma: τα σχήματα μένουν διαδρομές που αλλάζουν, τα κείμενα μένουν κείμενο στις γραμματοσειρές σου, οι εικόνες μπαίνουν μέσα στο αρχείο. Ένα αρχείο ανά σελίδα.",
      "ctx.svg": "SVG", "svg.copy": "Αντιγραφή ως SVG", "svg.save": "Λήψη ως SVG", "svg.copied": "Αντιγράφηκε ως SVG. Επικόλλησέ το σε εφαρμογή vector ή σε αρχείο κειμένου.",
      "svg.noClip": "Η αντιγραφή δεν δούλεψε εδώ. Χρησιμοποίησε τη Λήψη ως SVG.", "svg.none": "Τίποτα εδώ δεν μπορεί να γίνει SVG.",
      "imp.svgAs": "Άνοιγμα αυτού του SVG ως", "imp.svgShapes": "Επεξεργάσιμα σχήματα", "imp.svgShapesHint": "Σχήματα, γραμμές και κείμενα που αλλάζεις, σημείο προς σημείο.",
      "imp.svgPic": "Εικόνα", "imp.svgPicHint": "Το σχέδιο ως μία εικόνα, ακριβώς όπως φαίνεται.", "imp.svgFail": "Αυτό το SVG δεν διαβάστηκε ως σχήματα, οπότε μπήκε ως εικόνα.", "imp.svgAdded": "Προστέθηκαν {n} στοιχεία από το SVG.", "imp.svgSome": "Προστέθηκαν {n} στοιχεία από το SVG· {m} δεν μεταφέρθηκαν (συνδεδεμένες εικόνες, φίλτρα ή μάσκες).",
      "exp.web": "Ιστοσελίδα", "exp.webHint": "Ένα site από το σχέδιό σου: πραγματικό κείμενο που διαβάζουν οι μηχανές αναζήτησης και οι αναγνώστες οθόνης, οι σελίδες η μία κάτω από την άλλη, στο μέγεθος κάθε οθόνης. Παίρνεις ένα ZIP: ανέβασε ό,τι έχει μέσα στο GitHub Pages, στο Netlify ή στον δικό σου server. Δεν τρέχει κανένας κώδικας μέσα του.",
      "exp.webDone": "Αποθηκεύτηκε. Αποσυμπίεσέ το και ανέβασε τα αρχεία σε όποιον web host θέλεις.",
      "ctx.link": "Σύνδεσμος", "lnk.hint": "Μια διεύθυνση web, ένα email (mailto:onoma@example.com), ένα τηλέφωνο (tel:+30…) ή #p2 για τη σελίδα 2 αυτού του σχεδίου. Λειτουργεί στην ιστοσελίδα και στο PDF.",
      "lnk.ph": "https://…", "lnk.save": "Αποθήκευση συνδέσμου", "lnk.remove": "Αφαίρεση συνδέσμου", "lnk.bad": "Αυτός δεν είναι σύνδεσμος που μπορεί να χρησιμοποιηθεί.",
      "ctx.blend": "Ανάμειξη", "bl.steps": "Βήματα", "bl.make": "Ανάμειξη", "bl.update": "Ενημέρωση", "bl.release": "Αποδέσμευση",
      "bl.hint": "Σχήματα σε ίσα βήματα από το ένα σχήμα στο άλλο: θέση, μέγεθος, περίγραμμα και χρώματα. Άλλαξες ένα από τα δύο; Πάτα Ενημέρωση.",
      "bl.gone": "Ένα από τα δύο σχήματα αυτής της ανάμειξης δεν υπάρχει πια. Η Αποδέσμευση κρατά τα βήματα ως απλά σχήματα.",
      "bl.made": "Προστέθηκαν {n} βήματα", "bl.released": "Τα βήματα είναι πλέον απλά σχήματα", "bl.full": "Αυτό το σχέδιο έχει πάρα πολλά στοιχεία για ανάμειξη.",
      "dlg.rename": "Μετονομασία", "a11y.canvas": "Καμβάς σχεδίου", "a11y.pages": "Σελίδες",
      // designkit fx.js SHAPES names (a pack language translates them here)
      "shp.rect": "Τετράγωνο", "shp.rounded": "Στρογγυλεμένο", "shp.circle": "Κύκλος", "shp.triangle": "Τρίγωνο", "shp.rtriangle": "Ορθογώνιο τρίγωνο", "shp.diamond": "Ρόμβος", "shp.pentagon": "Πεντάγωνο", "shp.hexagon": "Εξάγωνο", "shp.octagon": "Οκτάγωνο", "shp.star": "Αστέρι", "shp.burst": "Σήμα", "shp.heart": "Καρδιά", "shp.cross": "Σταυρός", "shp.arrow": "Βέλος", "shp.chevron": "Σιρίτι", "shp.parallelogram": "Παραλληλόγραμμο", "shp.trapezoid": "Τραπέζιο", "shp.arch": "Αψίδα", "shp.drop": "Σταγόνα", "shp.shield": "Ασπίδα", "shp.bubble": "Συννεφάκι",
      // designkit fx.js TEXT_FX names (a pack language translates them here)
      "tfx.none": "Κανένα", "tfx.shadow": "Σκιά", "tfx.lift": "Ανύψωση", "tfx.hollow": "Κούφιο", "tfx.outline": "Περίγραμμα", "tfx.splice": "Μετατόπιση", "tfx.echo": "Ηχώ", "tfx.glitch": "Glitch", "tfx.neon": "Νέον", "tfx.background": "Φόντο",
      // designkit fx.js FILTERS names (a pack language translates them here)
      "flt.none": "Πρωτότυπο", "flt.vivid": "Ζωντανό", "flt.warm": "Ζεστό", "flt.cool": "Δροσερό", "flt.aegean": "Αιγαίο", "flt.summer": "Καλοκαίρι", "flt.mono": "Ασπρόμαυρο", "flt.noir": "Νουάρ", "flt.sepia": "Σέπια", "flt.vintage": "Ρετρό", "flt.faded": "Ξεθωριασμένο", "flt.drama": "Δραματικό", "flt.soft": "Απαλό"
    }
  };
  if (window.orosI18n) window.orosI18n.table(STRINGS, "atelier", LANG);
  AT.STRINGS = STRINGS;
  // The other files add their own tables to AT.STRINGS: a pack language
  // gets their lines too (STR[LANG], built by orosI18n.table).
  AT.addStrings = function (STR) {
    if (window.orosI18n) window.orosI18n.table(STR, "atelier", LANG);
    Object.keys(STR).forEach(function (l) {
      STRINGS[l] = STRINGS[l] || {};
      Object.keys(STR[l]).forEach(function (k) { STRINGS[l][k] = STR[l][k]; });
    });
  };
  // Dates and numbers: the language's locale.
  AT.locale = function () { return window.orosI18n ? window.orosI18n.locale(LANG) : (LANG === "el" ? "el-GR" : "en-GB"); };
  // For shared modules that know only "el" and "en".
  AT.BASE = LANG === "el" ? "el" : "en";

  function t(key, vars) {
    var s = (STRINGS[LANG] && STRINGS[LANG][key]) || STRINGS.en[key] || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split("{" + k + "}").join(String(vars[k])); });
    return s;
  }
  AT.t = t;
  // { en, el } (and a pack language's own, see templates.js) → this language's text
  AT.lbl = function (o) { return o ? (LANG === "el" ? o.el : (o[LANG] != null ? o[LANG] : o.en)) : ""; };
  // [id, EN, EL] rows (categories, groups): a pack language's text is row[LANG]
  AT.lbl3 = function (r) { return r ? (LANG === "el" ? r[2] : (r[LANG] != null ? r[LANG] : r[1])) : ""; };
  // presets.js rows [id, group, EN, EL, …]
  // designkit fx.js SHAPES / TEXT_FX / FILTERS entry → its name. A pack
  // language reads the "shp." / "tfx." / "flt." line of this table, while
  // its English is still the designkit's.
  AT.fxLbl = function (pre, o) {
    if (!o) return "";
    var k = pre + "." + o.id;
    if (LANG !== "en" && LANG !== "el" && STRINGS.en[k] === o.en && STRINGS[LANG] && STRINGS[LANG][k]) return STRINGS[LANG][k];
    return AT.lbl(o);
  };
  AT.presetName = function (p) { return LANG === "el" ? p[3] : (p[LANG] != null ? p[LANG] : p[2]); };

  // BOOT MARKER
  try { console.log("[orOS] atelier app v1.0.0 booted"); } catch (e) {}

  // ---------- 2. Helpers + toasts ----------
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }
  AT.$ = $; AT.el = el;

  var ICONS = {
    back: '<path d="M15 5l-7 7 7 7"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    templates: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9h16M9 9v11"/>',
    elements: '<circle cx="8" cy="8" r="4"/><path d="M14 14h6v6h-6z"/><path d="M17 3l3.5 6h-7z"/>',
    text: '<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    background: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 15l5-5 5 5 3-3 5 5"/>',
    colour: '<path d="M12 3a9 9 0 1 0 0 18c1 0 1.5-.8 1.5-1.6 0-1.2-1-1.4-1-2.4 0-.8.6-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4-4-7.5-9-7.5z"/><circle cx="7.5" cy="11" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16.5" cy="11" r="1"/>',
    effects: '<path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    filters: '<circle cx="9" cy="9" r="5"/><circle cx="15" cy="9" r="5"/><circle cx="12" cy="15" r="5"/>',
    adjust: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    pen: '<path d="M12 19l7-7 3 3-7 7z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18z"/><path d="M2 2l7.6 7.6"/><circle cx="11" cy="11" r="2"/>',
    ops: '<rect x="3" y="3" width="12" height="12" rx="1"/><circle cx="15" cy="15" r="6"/>',
    outline: '<path d="M7 21l14-14-3-3L4 18z"/><path d="M4 18l3 3"/>',
    textpath: '<path d="M3 19c4-10 14-10 18 0" stroke-dasharray="2 2"/><path d="M7 11l-1-4h6M9 7v6M14 6l2 6 2-6"/>',
    svg: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 17l2-5 2 5M14 12l1.5 5 1.5-5"/>',
    nodes: '<path d="M4 18C6 8 18 8 20 18"/><rect x="2" y="16" width="4" height="4"/><rect x="18" y="16" width="4" height="4"/><path d="M12 10.5V5M8 5h8"/><circle cx="8" cy="5" r="1.5"/><circle cx="16" cy="5" r="1.5"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M2 6h14a2 2 0 0 1 2 2v14"/>',
    flip: '<path d="M12 3v18"/><path d="M8 7L3 17h5z"/><path d="M16 7l5 10h-5z"/>',
    mask: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
    position: '<rect x="8" y="8" width="12" height="12" rx="1"/><path d="M4 16V5a1 1 0 0 1 1-1h11"/>',
    op: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    unlock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
    group: '<rect x="3" y="3" width="18" height="18" rx="2" stroke-dasharray="3 2"/><rect x="7" y="7" width="6" height="6" rx="1"/><rect x="11" y="11" width="6" height="6" rx="1"/>',
    ungroup: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/><path d="M15 5h4v4M9 19H5v-4" stroke-dasharray="2 2"/>',
    roller: '<rect x="4" y="3" width="14" height="6" rx="1.5"/><path d="M18 6h2v5h-8v3"/><rect x="10.5" y="14" width="3" height="7" rx="1"/>',
    layers: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
    blend: '<circle cx="5" cy="12" r="2.5"/><circle cx="11.5" cy="12" r="3.5"/><rect x="16.5" y="7" width="5" height="10" rx="1"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    bold: '<path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z"/>',
    italic: '<path d="M10 5h8M6 19h8M14 5l-4 14"/>',
    underline: '<path d="M7 4v7a5 5 0 0 0 10 0V4M5 20h14"/>',
    caps: '<path d="M3 19l4-14 4 14M4.5 14h5"/><path d="M13 19l4-14 4 14M14.5 14h5"/>',
    al: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>', ac: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
    ar: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>', aj: '<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>',
    spacing: '<path d="M8 4v16M4 8l4-4 4 4M4 16l4 4 4-4"/><path d="M15 8h6M15 12h6M15 16h6"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    check: '<path d="M5 12l5 5L20 7"/>',
    download: '<path d="M12 4v12M7 11l5 5 5-5"/><path d="M4 20h16"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    sources: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"/>',
    anim: '<path d="M4 12h3"/><path d="M5 7h4"/><path d="M5 17h4"/><circle cx="15" cy="12" r="6"/>',
    brand: '<path d="M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z"/>',
    present: '<rect x="3" y="4" width="18" height="12" rx="1"/><path d="M12 16v4M8 20h8"/>',
    ai: '<path d="M10 3l1.6 4.4L16 9l-4.4 1.6L10 15l-1.6-4.4L4 9l4.4-1.6z"/><path d="M18 13l.9 2.1L21 16l-2.1.9L18 19l-.9-2.1L15 16l2.1-.9z"/>',
    cutout: '<path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2"/><circle cx="12" cy="9.5" r="2.5"/><path d="M7.5 17a4.5 4.5 0 0 1 9 0"/>',
    erase: '<path d="M7 20h11"/><path d="M5.5 14.5l8-8a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L12 18H8.5z"/><path d="M9.5 10.5l5 5"/><path d="M18 2.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z"/>',
    grab: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10.5V4a1.5 1.5 0 0 1 3 0v6.5"/><path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5a6 6 0 0 1-5-2.7L3 14.5a1.6 1.6 0 0 1 2.6-1.8L8 15"/>',
    medit: '<path d="M4 20l9.5-9.5"/><path d="M14.5 6.5l3 3"/><path d="M12.5 8.5l3 3"/><path d="M19 3l.5 1.5L21 5l-1.5.5L19 7l-.5-1.5L17 5l1.5-.5z"/><path d="M8 3l.4 1.1L9.5 4.5l-1.1.4L8 6l-.4-1.1L6.5 4.5l1.1-.4z"/>',
    mexpand: '<path d="M8 3H3v5"/><path d="M16 3h5v5"/><path d="M8 21H3v-5"/><path d="M16 21h5v-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
    editpic: '<path d="M3 17l5-5 4 4 3-3 6 6"/><circle cx="8" cy="7" r="2"/><path d="M14 4l6 6-3 3-6-6z"/>',
    replace: '<path d="M4 9a8 8 0 0 1 14-3l2 2"/><path d="M20 4v4h-4"/><path d="M20 15a8 8 0 0 1-14 3l-2-2"/><path d="M4 20v-4h4"/>',
    table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14.5h18M9 9v11M15 9v11"/>',
    chart: '<path d="M4 20h16"/><path d="M7 16v-5M12 16V6M17 16v-8"/>',
    chartBar: '<path d="M4 4v16"/><path d="M4 7h9M4 12h14M4 17h6"/>',
    chartLine: '<path d="M4 20h16"/><path d="M4 16l5-6 4 3 7-8"/>',
    palette: '<path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-.9.8-1.7 1.7-1.7H16a5 5 0 0 0 5-5c0-4-4-7.2-9-7.2z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
    link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
    chartPie: '<path d="M12 3a9 9 0 1 0 9 9h-9z"/><path d="M15 3.5A9 9 0 0 1 20.5 9H15z"/>'
  };
  function icon(name) {
    return '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || "") + "</svg>";
  }
  function iconBtn(name, label, cls) {
    var b = el("button", "icon-btn" + (cls ? " " + cls : ""));
    b.type = "button";
    b.innerHTML = icon(name);
    b.setAttribute("aria-label", label);
    b.title = label;
    return b;
  }
  function setIcon(btn, name, label) {
    btn.innerHTML = icon(name);
    btn.setAttribute("aria-label", label);
    btn.title = label;
  }
  AT.icon = icon; AT.iconBtn = iconBtn; AT.setIcon = setIcon;

  // Library icon (Tabler data) as an inline SVG built node by node:
  // the path strings are static data, never markup.
  var SVG_NS = "http://www.w3.org/2000/svg";
  AT.libIcon = function (entry, size) {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("width", String(size || 24)); svg.setAttribute("height", String(size || 24));
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2"); svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    entry[4].forEach(function (d) {
      var p = document.createElementNS(SVG_NS, "path");
      p.setAttribute("d", d);
      svg.appendChild(p);
    });
    return svg;
  };
  AT.svgPath = function (d, w, h, fill) {
    var svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.setAttribute("aria-hidden", "true");
    var p = document.createElementNS(SVG_NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("fill", fill || "currentColor");
    svg.appendChild(p);
    return svg;
  };

  var toastTimer = null;
  function toast(msg, action, fn) {
    var n = $("toast");
    n.innerHTML = "";
    n.appendChild(el("span", "", msg));
    if (action && fn) {
      var b = el("button", "toast-btn", action);
      b.type = "button";
      b.addEventListener("click", function () { hideToast(); fn(); });
      n.appendChild(b);
    }
    n.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, action ? 8000 : 2800);
  }
  function hideToast() { $("toast").classList.remove("on"); }
  AT.toast = toast;
  AT.live = function (msg) {
    var n = $("live");
    n.textContent = "";
    setTimeout(function () { n.textContent = msg; }, 30);
  };

  // Design units: screen designs in px (= pt), print designs in mm.
  AT.isPrint = function (doc) { return (doc || AT.doc).setup.unit === "mm"; };
  AT.unitLbl = function (doc) { return AT.isPrint(doc) ? "mm" : "px"; };
  AT.fmtLen = function (pt, doc) {
    if (!AT.isPrint(doc)) return String(Math.round(pt));
    return String(Math.round(M.toUnit(pt, "mm") * 10) / 10);
  };
  AT.parseLen = function (s, doc) {
    var v = parseFloat(String(s).replace(",", "."));
    if (!isFinite(v)) return null;
    return AT.isPrint(doc) ? M.fromUnit(v, "mm") : v;
  };

  function dialogHost() {
    try { return window.orosDialog || (window.parent && window.parent.orosDialog) || null; }
    catch (e) { return window.orosDialog || null; }
  }
  AT.dialogHost = dialogHost;

  // ---------- 3. Storage + prefs ----------
  var data = { ver: 1, docs: [], dt: {} };
  AT.doc = null;
  AT.prefs = { doc: null };

  function load() {
    var raw = null;
    try { raw = localStorage.getItem(STORAGE_KEY); } catch (e) {}
    if (raw) {
      try {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && Array.isArray(parsed.docs)) { data = M.normData(parsed); return; }
      } catch (e) {}
      try { localStorage.setItem(STORAGE_KEY + "-broken", raw); } catch (e) {}
      try { console.error("[orOS] atelier: unreadable data copied to " + STORAGE_KEY + "-broken"); } catch (e) {}
    }
    data = { ver: 1, docs: [], dt: {} };
  }
  function loadPrefs() {
    var p = null;
    try { p = JSON.parse(localStorage.getItem(PREFS_KEY) || "null"); } catch (e) {}
    p = p && typeof p === "object" ? p : {};
    AT.prefs = { doc: M.isId(p.doc) ? p.doc : null };
    // the user's own Pixabay / Pexels keys: this device only (R10)
    var k = p.keys && typeof p.keys === "object" ? p.keys : {}, keys = {};
    ["pixabay", "pexels"].forEach(function (id) {
      if (typeof k[id] === "string" && /^[A-Za-z0-9_-]{1,120}$/.test(k[id])) keys[id] = k[id];
    });
    if (Object.keys(keys).length) AT.prefs.keys = keys;
    // recently used Fontsource families (fonts.js): this device only
    if (Array.isArray(p.fonts)) {
      var fl = p.fonts.filter(function (f) {
        return f && AX.isExtraFont(f.id) && typeof f.name === "string" && f.name.length <= 60;
      }).slice(0, 24).map(function (f) { return { id: f.id, name: f.name }; });
      if (fl.length) AT.prefs.fonts = fl;
    }
  }
  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(AT.prefs)); } catch (e) {}
  }
  AT.savePrefs = savePrefs;

  // ---------- 3b. Designs on the orOS disk (AT-DISK) ----------
  // With the orOS disk, every design is a file in Files › Atelier
  // (designkit/docstore.js, as Layout's LY-DISK): loaded at boot,
  // written when it changes, synced by Vault Drive like any file.
  // oros-atelier-data stays as the old slice for devices that still run
  // an older orOS (merged in, never grown). Without the disk (a page
  // opened on its own) everything stays in localStorage as before.
  var disk = null, diskStore = null, diskReady = false, diskPulls = [], diskFailShown = false;
  function diskFs() {
    try { return (window.parent && window.parent !== window && window.parent.orosFS) || null; }
    catch (e) { return null; }
  }
  // the words of its text boxes, in page order (≤ 1000), for search
  function boxTextOf(d) {
    var pos = {}, n = 0, out = [];
    (d.pages || []).forEach(function (p) { pos[p.id] = p.pos || 0; });
    (d.items || []).filter(function (it) {
      return it.ax && it.ax.k === "text" && typeof it.ax.tx === "string" && pos[it.pg] !== undefined;
    }).sort(function (a, b) {
      return pos[a.pg] - pos[b.pg] || (a.y || 0) - (b.y || 0) || (a.x || 0) - (b.x || 0);
    }).some(function (it) { out.push(it.ax.tx); n += it.ax.tx.length; return n >= 1000; });
    return out.join(" ").replace(/\s+/g, " ").trim().slice(0, 1000);
  }
  function startDisk() {
    var fs = diskFs();
    if (!fs || !window.orosDocStore || !window.OrosFilesCore) return null;
    var store = diskStore = window.orosDocStore.create({ dir: DISK_DIR, ext: ".orosdesign", kind: "oros-atelier-package", ver: 1, fs: fs, M: M, core: window.OrosFilesCore });
    return window.orosDocStore.open({
      store: store, M: M, fs: fs, ls: window.localStorage, rescue: "atelier-data",
      keys: { legacy: STORAGE_KEY, index: INDEX_KEY, open: OPEN_KEY },
      entry: function (d) { return { tx: boxTextOf(d) }; }
    });
  }
  function diskSaved(res) {
    if (res && res.failed && !diskFailShown) { diskFailShown = true; toast(t("toast.diskSave")); }
    if (res && !res.failed) diskFailShown = false;
    return res;
  }
  // after a pull or a disk change: the designs that changed
  function diskApply(next, changed) {
    if (!changed.length) return;
    var openId = AT.doc ? AT.doc.id : null;
    data = next;
    disk.save(data).then(diskSaved);
    if (openId) {
      var d = findDoc(openId);
      if (!d) { toast(t("toast.gone")); goHome(); return; }
      var was = AT.doc;
      AT.doc = d;
      if (changed.indexOf(openId) >= 0 && JSON.stringify(d) !== JSON.stringify(was)) emit("remote");
    } else renderHome();
  }
  var rescanning = false, rescanAgain = false;
  function diskRescan() {
    if (!disk || !diskReady) return;
    if (rescanning) { rescanAgain = true; return; }
    rescanning = true;
    var openBefore = AT.doc ? JSON.stringify(AT.doc) : null;
    disk.rescan(data).then(function (r) {
      rescanning = false;
      // an edit made while the files were read is merged, never lost
      var now2 = r.data;
      if (AT.doc && JSON.stringify(AT.doc) !== openBefore) now2 = M.mergeData(now2, { docs: [AT.doc], dt: {} });
      diskApply(now2, r.changed);
      if (rescanAgain) { rescanAgain = false; diskRescan(); }
    }, function () { rescanning = false; });
  }
  function watchVault() {
    var v = null;
    try { v = window.parent && window.parent !== window ? window.parent.orosVault : null; } catch (e) { v = null; }
    if (!v || typeof v.onStatus !== "function") return;
    var off = v.onStatus(function (kind, detail) {
      if (kind === "stats" && detail && (detail.downloaded > 0 || detail.deleted > 0 || detail.conflicts > 0)) diskRescan();
    });
    window.addEventListener("pagehide", function () { if (typeof off === "function") off(); });
  }
  // A design's own file opened from Files (or "Open with"): that
  // design opens, it is not imported again as a copy.
  AT.openStored = function (name, pkg) {
    var p = disk && diskStore ? diskStore.parse(name) : null;
    if (!p || p.conflict || !pkg || !pkg.doc || pkg.doc.id !== p.id || !findDoc(p.id)) return false;
    openDoc(p.id);
    return true;
  };
  AT.onDisk = function () { return !!disk; };
  // → Promise: the designs from the disk (or the local copy)
  function loadDisk() {
    disk = startDisk();
    if (!disk) return Promise.resolve();
    return disk.load().then(function (res) {
      data = res.data;
      diskReady = true;
      diskSaved({ failed: res.writeFailed });
      if (res.failed) toast(t("toast.diskRead", { n: res.failed }));
      diskPulls.splice(0).forEach(function (inc) { var r = disk.absorb(data, inc); diskApply(r.data, r.changed); });
      watchVault();
      disk.sweepRescue();
    }, function () {
      // the disk cannot be read now: this session works as before, in
      // localStorage; the next start reads the disk again
      disk = null;
      toast(t("toast.diskOff"));
    });
  }

  var saveTimer = null, saveFailShown = false, bigWarned = {};
  function saveNow() {
    clearTimeout(saveTimer); saveTimer = null;
    if (disk) {
      if (diskReady) disk.save(data, AT.doc).then(diskSaved);
      if (window.__orosSyncApi) window.__orosSyncApi.dirty();
      return true;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      saveFailShown = false;
    } catch (e) {
      if (!saveFailShown) { saveFailShown = true; toast(t("toast.save")); }   // R30
      if (window.__orosSyncApi) window.__orosSyncApi.dirty();
      return false;
    }
    if (window.__orosSyncApi) window.__orosSyncApi.dirty();
    return true;
  }
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 400);
  }
  AT.save = save; AT.flush = function () { if (saveTimer) saveNow(); };
  AT.data = function () { return data; };

  function findDoc(id) { return M.find(data.docs, id); }
  AT.findDoc = findDoc;

  // ---------- 4. Undo + mutations ----------
  // A mutation snapshots the open design first, runs fn(doc, now)
  // (which stamps what it changes, R27), normalizes, saves. Undo
  // re-applies a snapshot as NEW edits (fresh mtimes, tombstones),
  // so it syncs like any other change.
  var undoStack = [], redoStack = [], gesture = null;
  var listeners = {};
  AT.on = function (ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); };
  function emit(ev, arg) { (listeners[ev] || []).forEach(function (fn) { try { fn(arg); } catch (e) { console.error(e); } }); }
  AT.emit = emit;

  var lastNow = 0;
  function now() { lastNow = Math.max(Date.now(), lastNow + 1); return lastNow; }
  AT.now = now;

  function replaceDoc(nd) {
    var i = data.docs.indexOf(AT.doc);
    if (i < 0) return;
    data.docs[i] = nd;
    AT.doc = nd;
  }

  // fn returns false to cancel. During a gesture (drag, slider, live
  // typing) the doc changes without saving; endGesture saves once.
  function op(fn) {
    if (!AT.doc) return false;
    var before = gesture || JSON.stringify(AT.doc);
    var work = JSON.parse(JSON.stringify(AT.doc));
    var res = fn(work, now());
    if (res === false) return false;
    var nd = M.normDoc(work);
    var after = JSON.stringify(nd);
    if (after === JSON.stringify(AT.doc)) return false;
    if (!gesture) pushUndo(before);
    replaceDoc(nd);
    if (gesture) emit("doc");
    else commit();
    return true;
  }
  AT.op = op;
  AT.beginGesture = function () { if (!gesture && AT.doc) gesture = JSON.stringify(AT.doc); };
  AT.endGesture = function () {
    if (!gesture) return;
    var g = gesture; gesture = null;
    if (g !== JSON.stringify(AT.doc)) { pushUndo(g); commit(); }
  };
  AT.inGesture = function () { return !!gesture; };

  // Edit items by id: fn(item, doc, now) per item; stamps them.
  AT.editItems = function (ids, fn) {
    return op(function (doc, nw) {
      var any = false;
      ids.forEach(function (id) {
        var it = M.find(doc.items, id);
        if (!it) return;
        var before = JSON.stringify(it);
        if (fn(it, doc, nw) === false) return;
        if (it.ax && it.ax.k === "text") it.h = AX.textHeight(M.normItem(it) || it);
        if (JSON.stringify(it) !== before) { M.touch(it, nw); any = true; }
      });
      if (!any) return false;
    });
  };

  function pushUndo(snap) {
    undoStack.push(snap);
    if (undoStack.length > UNDO_MAX) undoStack.shift();
    redoStack = [];
  }

  function commit() {
    save();
    var bytes = M.docBytes(AT.doc);
    if (bytes > DOC_WARN && !bigWarned[AT.doc.id]) {
      bigWarned[AT.doc.id] = 1;
      toast(t("toast.big", { n: Math.round(bytes / 1024) }));
    }
    emit("doc");
  }
  AT.commit = commit;

  // Make the open doc look like `target` with fresh stamps.
  function withoutM(e) { var o = {}; Object.keys(e).forEach(function (k) { if (k !== "m" && k !== "h") o[k] = e[k]; }); return o; }
  function applyState(target, curDoc) {
    var cur = curDoc || AT.doc, t0 = now();
    var nd = JSON.parse(JSON.stringify(cur));
    if (cur.name !== target.name || JSON.stringify(cur.setup) !== JSON.stringify(target.setup)) {
      nd.name = target.name; nd.setup = target.setup; nd.m = Math.max(t0, cur.m + 1);
    }
    M.COLLECTIONS.forEach(function (c) {
      if (c === "rec") return;
      var tmap = {}, cmap = {};
      target[c].forEach(function (e) { tmap[e.id] = e; });
      cur[c].forEach(function (e) { cmap[e.id] = e; });
      var list = [];
      Object.keys(tmap).forEach(function (id) {
        var e = tmap[id], ce = cmap[id];
        if (ce && JSON.stringify(withoutM(ce)) === JSON.stringify(withoutM(e))) { list.push(ce); return; }
        var copy = JSON.parse(JSON.stringify(e));
        copy.m = Math.max(t0, (ce ? ce.m : 0) + 1, (nd.tombs[id] || 0) + 1);
        list.push(copy);
      });
      Object.keys(cmap).forEach(function (id) { if (!tmap[id]) nd.tombs[id] = Math.max(t0, cmap[id].m); });
      nd[c] = list;
    });
    return M.normDoc(nd);
  }

  AT.undo = function () {
    if (!AT.doc || !undoStack.length) return;
    AT.endGesture();
    if (!undoStack.length) return;
    var snap = undoStack.pop();
    redoStack.push(JSON.stringify(AT.doc));
    replaceDoc(applyState(JSON.parse(snap)));
    commit();
  };
  AT.redo = function () {
    if (!AT.doc || !redoStack.length) return;
    var snap = redoStack.pop();
    undoStack.push(JSON.stringify(AT.doc));
    replaceDoc(applyState(JSON.parse(snap)));
    commit();
  };
  // A design changed outside the editor (an automation): saved; the
  // open design keeps an undo step for it. restoreDoc(id, snapshot)
  // brings a design back to an earlier copy as new edits (synced).
  AT.putDoc = function (nd) {
    var i = -1;
    data.docs.forEach(function (d, j) { if (d.id === nd.id) i = j; });
    if (i < 0) return false;
    nd = M.normDoc(nd);
    if (JSON.stringify(nd) === JSON.stringify(data.docs[i])) return false;
    var open = AT.doc && AT.doc.id === nd.id;
    if (open) { AT.endGesture(); pushUndo(JSON.stringify(AT.doc)); AT.doc = nd; }
    data.docs[i] = nd;
    if (open) commit(); else save();
    return true;
  };
  AT.restoreDoc = function (id, snap) {
    var d = findDoc(id);
    if (!d || !snap) return false;
    return AT.putDoc(applyState(JSON.parse(JSON.stringify(snap)), d));
  };
  AT.canUndo = function () { return undoStack.length > 0; };
  AT.canRedo = function () { return redoStack.length > 0; };

  // ---------- 5. Home ----------
  var thumbs = {};          // key → dataURL
  function docTitle(d) { return d.name || t("doc.untitled"); }
  AT.docTitle = docTitle;
  function fmtDate(ms) {
    var d = new Date(ms);
    var dd = ("0" + d.getDate()).slice(-2), mm = ("0" + (d.getMonth() + 1)).slice(-2);
    var hh = ("0" + d.getHours()).slice(-2), mi = ("0" + d.getMinutes()).slice(-2);
    if (LANG !== "el" && LANG !== "en") {
      try { return d.toLocaleString(AT.locale(), { dateStyle: "short", timeStyle: "short" }); } catch (e) {}
    }
    return LANG === "el" ? dd + "/" + mm + "/" + d.getFullYear() + " " + hh + ":" + mi
      : d.getFullYear() + "-" + mm + "-" + dd + " " + hh + ":" + mi;
  }

  // First page as a small picture (cached per content).
  function thumbOf(d, box, key) {
    if (thumbs[key]) return thumbs[key];
    var pages = M.pagesInOrder(d);
    if (!pages.length || !T.isLoaded("sans-r")) return null;
    try {
      var scale = box / Math.max(d.setup.w, d.setup.h) * Math.min(2, window.devicePixelRatio || 1);
      var cv = AT.draw.renderPage(d, pages[0], scale, { maxSide: 600, background: "#ffffff" });
      return (thumbs[key] = cv.toDataURL("image/png"));
    } catch (e) { return null; }
  }
  AT.thumbOf = thumbOf;
  AT.dropThumbs = function () { thumbs = {}; };

  function presetSize(p) {
    var mm = p[6] === "mm";
    return { w: mm ? M.fromUnit(p[4], "mm") : p[4], h: mm ? M.fromUnit(p[5], "mm") : p[5], unit: p[6] };
  }
  AT.presetSize = presetSize;

  function sizeIcon(w, h) {
    var box = el("span", "size-ico");
    var r = w / h, bw = r >= 1 ? 30 : Math.max(8, 30 * r), bh = r >= 1 ? Math.max(8, 30 / r) : 30;
    var s = el("span", "size-box");
    s.style.width = bw + "px"; s.style.height = bh + "px";
    box.appendChild(s);
    return box;
  }

  var tplDocs = {};          // template id → design built once (thumbnails)
  function tplDoc(tpl) {
    if (tpl.mine) return tpl.mine;
    if (!tplDocs[tpl.id]) tplDocs[tpl.id] = AX.fromTemplate(tpl, LANG, 1);
    return tplDocs[tpl.id];
  }
  AT.tplDoc = tplDoc;

  // ---------- Template library (home and the Templates panel) ----------
  // Previews are drawn on the fly, only for cards that scroll into view,
  // a few per frame, and kept as small PNGs for the session.
  var THUMB_BOX = 220;
  var thumbQ = [], thumbPumping = false, thumbIO = null;
  function putThumb(th, url) {
    th.classList.remove("wait");
    var img = el("img"); img.src = url; img.alt = ""; th.appendChild(img);
  }
  function pumpThumbs() {
    if (thumbPumping) return;
    thumbPumping = true;
    (window.requestAnimationFrame || setTimeout)(function () {
      thumbPumping = false;
      var t0 = Date.now();
      while (thumbQ.length && Date.now() - t0 < 30) {
        var job = thumbQ.shift();
        if (!job.th.isConnected || job.th.querySelector("img")) continue;
        var url = thumbOf(tplDoc(job.tpl), THUMB_BOX, thumbKey(job.tpl));
        if (url) putThumb(job.th, url);           // no fonts yet: the next render tries again
      }
      if (thumbQ.length) pumpThumbs();
    });
  }
  function thumbKey(tpl) { return "tpl:" + tpl.id + (tpl.mine ? ":" + tpl.mine.m : ""); }
  function lazyThumb(th, tpl) {
    var url = thumbs[thumbKey(tpl)];
    if (url) { putThumb(th, url); return; }
    th.classList.add("wait");
    var job = { th: th, tpl: tpl };
    if (!window.IntersectionObserver) { thumbQ.push(job); pumpThumbs(); return; }
    if (!thumbIO) {
      thumbIO = new IntersectionObserver(function (ents) {
        ents.forEach(function (e) {
          if (!e.isIntersecting) return;
          thumbIO.unobserve(e.target);
          if (e.target.tplJob) { thumbQ.push(e.target.tplJob); e.target.tplJob = null; }
        });
        pumpThumbs();
      }, { rootMargin: "240px" });
    }
    th.tplJob = job;
    thumbIO.observe(th);
  }

  // tools: search + category chips + count (built once per host);
  // grid: the cards. st { cat, q } is kept by the caller.
  // What search by meaning reads of a template (atelier/meaning.js):
  // its names, its category and its tags, in English and Greek.
  function tplMeaningText(TPL, tpl) {
    var c = TPL.CATS.filter(function (x) { return x[0] === tpl.cat; })[0] || [];
    return [tpl.en, tpl.el, c[1], c[2], tpl.tags ? tpl.tags.en : "", tpl.tags ? tpl.tags.el : ""].filter(Boolean).join(". ");
  }
  AT.tplMeaningText = function (tpl) { return tplMeaningText(AT.TEMPLATES, tpl); };
  function templateLibrary(tools, grid, st, onPick) {
    var TPL = AT.TEMPLATES;
    function card(tpl, into) {
      var b = el("button", "tpl-card");
      b.type = "button";
      var th = el("span", "tpl-thumb");
      th.style.setProperty("--ratio", String(tpl.h / tpl.w));
      lazyThumb(th, tpl);
      b.appendChild(th);
      b.appendChild(el("span", "tpl-name", AT.lbl(tpl)));
      if (!st.cat) {
        var c = TPL.CATS.filter(function (x) { return x[0] === tpl.cat; })[0];
        if (tpl.mine) b.appendChild(el("span", "tpl-cat", t("tl.mine")));
        else if (c) b.appendChild(el("span", "tpl-cat", AT.lbl3(c)));
      }
      b.title = AT.lbl(tpl);
      b.addEventListener("click", function () { onPick(tpl); });
      into.appendChild(b);
    }
    function meaning(list) {
      if (!AT.meaning) return;
      var host = el("div", "mn-part tl-mn");
      grid.appendChild(host);
      AT.meaning.block(host, st.q, function () {
        return TPL.list.filter(function (tpl) { return !st.cat || tpl.cat === st.cat; })
          .map(function (tpl) { return { k: tpl.id, text: tplMeaningText(TPL, tpl) }; });
      }, list.map(function (tpl) { return tpl.id; }), function (keys, box) {
        box.className = "mn-box tpl-mn";
        keys.slice(0, 12).forEach(function (k) {
          var tpl = TPL.list.filter(function (x) { return x.id === k; })[0];
          if (tpl) card(tpl, box);
        });
      });
    }
    function draw() {
      grid.innerHTML = "";
      var mine = myTemplates();
      if (st.cat === "mine" && !mine.length) st.cat = "";
      var list = TPL.match(TPL.list, st.cat, st.q);
      if (!st.cat && !(st.q || "").trim()) list = TPL.mix(list);
      if (!st.cat || st.cat === "mine") list = TPL.match(mine, st.cat, st.q).concat(st.cat ? [] : list);
      if (tools.tlCount) tools.tlCount.textContent = t("tl.count", { n: list.length });
      if (!list.length) { grid.appendChild(el("p", "hint", t("tl.none"))); meaning(list); return; }
      var cut = st.limit && !st.all && list.length > st.limit + 2;
      (cut ? list.slice(0, st.limit) : list).forEach(function (tpl) { card(tpl, grid); });
      if (cut) {
        var more = el("button", "btn ghost tl-more", t("tl.more", { n: list.length }));
        more.type = "button";
        more.addEventListener("click", function () { st.all = true; draw(); });
        grid.appendChild(more);
      }
      meaning(list);
    }
    var hasMine = myTemplates().length > 0;
    if (tools.tlBuilt && tools.tlMine !== hasMine) { tools.tlBuilt = false; if (st.cat === "mine") st.cat = ""; }
    if (!tools.tlBuilt) {
      tools.tlBuilt = true;
      tools.tlMine = hasMine;
      tools.innerHTML = "";
      var q = el("input", "inp sm");
      q.type = "search"; q.autocomplete = "off"; q.spellcheck = false;
      q.placeholder = t("tl.search"); q.setAttribute("aria-label", t("tl.search"));
      q.value = st.q || "";
      var timer = 0;
      q.addEventListener("input", function () {
        clearTimeout(timer);
        timer = setTimeout(function () { st.q = q.value; draw(); }, 120);
      });
      var chips = el("div", "chips");
      chips.setAttribute("role", "group");
      [["", t("tl.all"), t("tl.all")]].concat(hasMine ? [["mine", t("tl.mine"), t("tl.mine")]] : [], TPL.usedCats(TPL.list)).forEach(function (c) {
        var b = el("button", "chip-btn" + ((st.cat || "") === c[0] ? " on" : ""), AT.lbl3(c));
        b.type = "button";
        b.setAttribute("aria-pressed", (st.cat || "") === c[0] ? "true" : "false");
        b.addEventListener("click", function () {
          st.cat = c[0];
          Array.prototype.forEach.call(chips.children, function (x) {
            var on = x === b;
            x.classList.toggle("on", on); x.setAttribute("aria-pressed", on ? "true" : "false");
          });
          draw();
        });
        chips.appendChild(b);
      });
      tools.tlCount = el("span", "tl-count");
      tools.appendChild(q); tools.appendChild(chips); tools.appendChild(tools.tlCount);
    }
    draw();
  }
  AT.templateLibrary = templateLibrary;

  // ---------- My templates (MYTPL-1) ----------
  // A design of one's own marked setup.ext.tpl = 1 (synced with the
  // design: the mark lives in its setup, stamped with its m) is listed
  // under "My templates" in both libraries, drawn from the design
  // itself. Picking it starts from a copy (M.copyDoc: new id, no mark);
  // the design stays as it is. Deleting it removes the template.
  function isMine(d) { return !!(d && d.setup && d.setup.ext && d.setup.ext.tpl === 1); }
  function myTemplates() {
    return data.docs.filter(isMine).slice().sort(function (a, b) { return b.m - a.m; }).slice(0, 200).map(function (d) {
      var nm = docTitle(d);
      return { id: "my-" + d.id, cat: "mine", en: nm, el: nm, w: d.setup.w, h: d.setup.h, mine: d };
    });
  }
  function setMine(id, on) {
    var d = findDoc(id);
    if (!d || isMine(d) === on) return;
    var x = Object.assign({}, d.setup.ext || {});
    if (on) x.tpl = 1; else delete x.tpl;
    d.setup.ext = Object.keys(x).length ? x : undefined;
    if (!d.setup.ext) delete d.setup.ext;
    stampDoc(d, now());
    data = M.normData(data);
    save();
    if (on) toast(t("tpl.mineOn"));
    renderHome();
  }
  // a new design from a built-in template or from one of mine
  function fromAnyTemplate(tpl, nw) {
    if (!tpl.mine) return AX.fromTemplate(tpl, LANG, nw);
    var c = M.copyDoc(tpl.mine, nw);
    if (c.setup.ext) { delete c.setup.ext.tpl; if (!Object.keys(c.setup.ext).length) delete c.setup.ext; }
    return M.normDoc(c);
  }
  AT.myTemplates = myTemplates; AT.isMyTemplate = isMine; AT.setMyTemplate = setMine; AT.fromAnyTemplate = fromAnyTemplate;
  var homeLib = { cat: "", q: "", limit: 12 };   // home: a sampler first, "Show all" for the rest

  function renderHome() {
    // sizes
    var sizes = $("sizes");
    if (!sizes.childNodes.length) {
      if (AT.collage) sizes.appendChild(AT.collage.homeCard());
      AT.PRESETS.groups.forEach(function (g) {
        var sec = el("div", "size-group");
        sec.appendChild(el("h3", "size-h", AT.lbl3(g)));
        var row = el("div", "size-row");
        AT.PRESETS.list.filter(function (p) { return p[1] === g[0]; }).forEach(function (p) {
          var b = el("button", "size-card");
          b.type = "button";
          var sz = presetSize(p);
          b.appendChild(sizeIcon(sz.w, sz.h));
          var tx = el("span", "size-txt");
          tx.appendChild(el("span", "size-name", AT.presetName(p)));
          tx.appendChild(el("span", "size-dim", p[4] + " × " + p[5] + " " + p[6]));
          b.appendChild(tx);
          b.addEventListener("click", function () {
            createDoc({ name: AT.presetName(p), w: sz.w, h: sz.h, unit: p[6] });
          });
          row.appendChild(b);
        });
        sec.appendChild(row);
        sizes.appendChild(sec);
      });
    }
    // templates
    templateLibrary($("tpl-tools"), $("tpls"), homeLib, function (tpl) { addDoc(fromAnyTemplate(tpl, now())); });
    // designs
    var host = $("docs");
    host.innerHTML = "";
    var q = ($("home-search").value || "").trim().toLocaleLowerCase();
    var docs = data.docs.slice().sort(function (a, b) { return M.maxM(b) - M.maxM(a) || M.cmpStr(a.id, b.id); });
    $("home-search").hidden = docs.length < 7;
    $("home-sub").textContent = docs.length === 1 ? t("home.count1") : docs.length ? t("home.count", { n: docs.length }) : "";
    $("home-empty").hidden = docs.length > 0;
    var shown = docs.filter(function (d) { return !q || docTitle(d).toLocaleLowerCase().indexOf(q) >= 0; });
    // folders: the open folder narrows the list (a search looks everywhere)
    if (AT.folders) {
      AT.folders.renderBar($("home-folders"), docs);
      if (!q) shown = shown.filter(AT.folders.inCurrent);
    }
    if (docs.length && !shown.length) host.appendChild(el("p", "hint", t(AT.folders && AT.folders.current() && !q ? "fo.empty" : "home.none")));
    renderSelBar(docs, shown);
    shown.forEach(function (d) {
      var card = el("div", "doc-card" + (pick && pick[d.id] ? " picked" : ""));
      if (pick) {
        var cb = el("input", "doc-check");
        cb.type = "checkbox"; cb.checked = !!pick[d.id]; cb.tabIndex = -1;
        cb.setAttribute("aria-hidden", "true");
        card.appendChild(cb);
        card.setAttribute("aria-pressed", pick[d.id] ? "true" : "false");
      }
      card.tabIndex = 0;
      card.setAttribute("role", "button");
      var th = el("div", "doc-thumb");
      th.style.setProperty("--ratio", String(Math.min(1.6, Math.max(0.4, d.setup.h / d.setup.w))));
      var url = thumbOf(d, 200, d.id + ":" + M.maxM(d) + ":" + d.items.length);
      if (url) { var img = el("img"); img.src = url; img.alt = ""; th.appendChild(img); }
      card.appendChild(th);
      var meta = el("div", "doc-meta");
      meta.appendChild(el("span", "doc-title", docTitle(d)));
      var n = d.pages.length;
      meta.appendChild(el("span", "doc-sub", (n === 1 ? t("home.pages1") : t("home.pages", { n: n })) + " · " + fmtDate(M.maxM(d))));
      if (M.needsNewer(d)) meta.appendChild(el("span", "doc-sub", t("unk.item")));
      card.appendChild(meta);
      var more = iconBtn("more", t("ed.more"), "doc-more");
      more.addEventListener("click", function (e) { e.stopPropagation(); cardMenu(d, more); });
      card.appendChild(more);
      var go = function () { if (pick) { if (pick[d.id]) delete pick[d.id]; else pick[d.id] = 1; renderHome(); } else openDoc(d.id); };
      card.addEventListener("click", go);
      card.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } });
      card.addEventListener("contextmenu", function (e) { e.preventDefault(); cardMenu(d, more); });
      if (pick) more.hidden = true;
      host.appendChild(card);
    });
  }
  AT.renderHome = renderHome;

  // ---------- picking several designs (delete in one go) ----------
  var pick = null;          // { docId: 1 } while picking, else null
  function renderSelBar(docs, shown) {
    var row = $("home-selrow"), bar = $("home-selbar");
    row.innerHTML = ""; bar.innerHTML = "";
    if (!docs.length) { pick = null; bar.hidden = true; return; }
    if (!pick) {
      var b = el("button", "btn small", t("home.select"));
      b.type = "button";
      b.addEventListener("click", function () { pick = {}; renderHome(); });
      row.appendChild(b);
      if (AT.recipes) {
        var rb = el("button", "btn small", t("rc.short"));
        rb.type = "button";
        rb.addEventListener("click", function () { AT.recipes.open(); });
        row.appendChild(rb);
      }
      if (AT.manageFiles) {
        var f = el("button", "btn small", t("fm.short"));
        f.type = "button";
        f.addEventListener("click", function () { AT.manageFiles(); });
        row.appendChild(f);
      }
      bar.hidden = true;
      return;
    }
    Object.keys(pick).forEach(function (id) { if (!findDoc(id)) delete pick[id]; });
    var n = Object.keys(pick).length;
    bar.hidden = false;
    bar.appendChild(el("span", "sel-n", t("home.picked", { n: n })));
    function add(label, cls, fn, off) {
      var b = el("button", "btn small" + (cls ? " " + cls : ""), label);
      b.type = "button"; b.disabled = !!off;
      b.addEventListener("click", fn);
      bar.appendChild(b);
      return b;
    }
    var allOn = shown.length && shown.every(function (d) { return pick[d.id]; });
    add(allOn ? t("cv.none.sel") : t("cv.all"), "", function () {
      shown.forEach(function (d) { if (allOn) delete pick[d.id]; else pick[d.id] = 1; });
      renderHome();
    });
    var cv = AT.canva && AT.canva.importedIds ? AT.canva.importedIds().filter(function (id) { return findDoc(id); }) : [];
    if (cv.length) add(t("home.fromCanva", { n: cv.length }), "", function () { cv.forEach(function (id) { pick[id] = 1; }); renderHome(); });
    if (AT.folders) {
      var mv = add(t("fo.move", { n: n }), "", function () {
        AT.folders.moveMenu(mv, Object.keys(pick), function () { pick = null; renderHome(); });
      }, !n);
    }
    if (AT.recipes) add(t("rc.runSel", { n: n }), "", function () { AT.recipes.open(Object.keys(pick)); }, !n);
    add(t("home.delSel", { n: n }), "danger", function () { deleteMany(Object.keys(pick)); }, !n);
    add(t("btn.cancel"), "", function () { pick = null; renderHome(); });
  }
  // several designs at once; one undo brings them all back
  function deleteMany(ids) {
    ids = ids.filter(function (id) { return findDoc(id); });
    if (!ids.length) return;
    var title = t("home.delAsk", { n: ids.length });
    var go = function (files) { pick = null; removeDocs(ids, files); };
    askFiles(ids, title, go, function () { AT.confirm(title, t("home.delOk"), function () { go(null); }); });
  }

  // Designs whose pictures, videos or sounds nothing else uses ask
  // first, with an opt-in box to delete those files too; otherwise()
  // when there are none (or it cannot be told within 15 s: the check
  // reads the documents on the orOS disk, AT-DISK)
  function askFiles(ids, title, done, otherwise) {
    var p = AT.filesOnlyIn ? AT.filesOnlyIn(ids) : null;
    Promise.race([Promise.resolve(p), new Promise(function (r) { setTimeout(function () { r(null); }, 15000); })])
      .then(null, function () { return null; }).then(function (files) {
        if (!files || !files.length) { otherwise(); return; }
        filesDialog(files, title, done);
      });
  }
  function filesDialog(files, title, done) {
    AT.openDialog(title, function (body, close) {
      var row = el("label", "chk-row");
      var cb = el("input"); cb.type = "checkbox";
      row.appendChild(cb);
      row.appendChild(el("span", "", t("del.files", { n: files.length })));
      body.appendChild(row);
      body.appendChild(el("p", "hint", t("del.filesHint")));
      var act = el("div", "dlg-actions");
      var c = el("button", "btn", t("btn.cancel")); c.type = "button";
      var o = el("button", "btn primary", t("home.delOk")); o.type = "button";
      c.addEventListener("click", close);
      o.addEventListener("click", function () { close(); done(cb.checked ? files : null); });
      act.appendChild(c); act.appendChild(o);
      body.appendChild(act);
    });
  }

  // tombstones the designs; undo brings them all back, unless their
  // files were deleted with them (those cannot come back)
  function removeDocs(ids, files) {
    var nw = now(), keep = [];
    ids.forEach(function (id) {
      var d = findDoc(id);
      keep.push(JSON.parse(JSON.stringify(d)));
      data.dt[id] = Math.max(nw, M.maxM(d));
      if (AT.prefs.doc === id) { AT.prefs.doc = null; savePrefs(); }
    });
    data = M.normData(data);
    save();
    renderHome();
    if (files) {
      AT.flush();
      AT.dropFiles(files, ids).then(function (n) { toast(t("del.done", { n: n })); });
      return;
    }
    toast(ids.length > 1 ? t("home.deleted", { n: ids.length }) : t("toast.docDeleted"), t("btn.undo"), function () { reviveDocs(keep); });
    return keep;
  }
  // resurrect deleted designs from their copies: every entity newer than
  // the tombstone (R17); one that is back already is left as it is
  function reviveDocs(keep) {
    var t1 = now(), n = 0;
    keep.forEach(function (k0) {
      if (!k0 || findDoc(k0.id)) return;
      var k = JSON.parse(JSON.stringify(k0));
      k.m = t1;
      M.COLLECTIONS.forEach(function (c) { (k[c] || []).forEach(function (e) { e.m = t1; }); });
      data.docs.push(M.normDoc(k));
      n++;
    });
    if (!n) return 0;
    data = M.normData(data);
    save();
    renderHome();
    return n;
  }
  // AT-DUP: the Assistant's delete (asked on the device first) and its Undo
  AT.removeDocs = function (ids) {
    ids = ids.filter(function (id) { return findDoc(id); });
    return ids.length ? removeDocs(ids, null) : [];
  };
  AT.reviveDocs = reviveDocs;

  function cardMenu(d, anchor) {
    AT.menu(anchor, [
      { label: t("card.open"), fn: function () { openDoc(d.id); } },
      { label: t("card.rename"), fn: function () { renameDoc(d.id); } },
      { label: t("card.dup"), fn: function () { duplicateDoc(d.id); } },
      { label: t(isMine(d) ? "card.noTpl" : "card.asTpl"), fn: function () { setMine(d.id, !isMine(d)); } },
      { label: t("fo.moveOne"), hide: !AT.folders, fn: function () { AT.folders.moveMenu(anchor, [d.id]); } },
      { label: t("card.pkg"), fn: function () { AT.io.exportPackage(d); } },
      { label: t("card.del"), danger: true, fn: function () { deleteDoc(d.id); } }
    ]);
  }

  function stampDoc(d, nowMs) { d.m = Math.max(nowMs, (d.m || 0) + 1); }

  function renameDoc(id) {
    var d = findDoc(id);
    if (!d) return;
    AT.prompt(t("dlg.rename"), docTitle(d), function (v) {
      v = String(v || "").trim().slice(0, 120);
      if (!v || v === d.name) return;
      if (AT.doc && AT.doc.id === id) {
        op(function (doc, nw) { doc.name = v; stampDoc(doc, nw); });
        $("ed-name").textContent = v;
      } else {
        d.name = v; stampDoc(d, now());
        save();
      }
      renderHome();
    });
  }
  AT.renameDoc = renameDoc;

  function duplicateDoc(id) {
    var d = findDoc(id);
    if (!d) return;
    var copy = JSON.parse(JSON.stringify(d));
    var nw = now();
    copy.id = M.newId("doc");
    copy.name = t("doc.copy", { name: docTitle(d) }).slice(0, 120);
    copy.m = nw;
    M.COLLECTIONS.forEach(function (c) { (copy[c] || []).forEach(function (e) { e.m = nw; if (c === "stories") e.h = []; }); });
    copy.tombs = {};
    data.docs.push(M.normDoc(copy));
    data = M.normData(data);
    save();
    renderHome();
  }

  // new designs made from an open one (magic resize copies): saved
  // next to it, in the same folder; none of them is opened
  function addCopies(list, fromId) {
    var nw = now();
    list.forEach(function (copy) {
      copy.id = M.newId("doc");
      copy.m = nw;
      // new page and element ids: drawings cached for the original's
      // elements (at their old sizes) must not be reused for these
      var pg = {};
      copy.pages.forEach(function (p) { pg[p.id] = M.newId("pg"); p.id = pg[p.id]; });
      copy.items.forEach(function (it) { it.id = M.newId("it"); if (pg[it.pg]) it.pg = pg[it.pg]; });
      (copy.guides || []).forEach(function (g) { if (pg[g.pg]) g.pg = pg[g.pg]; });
      M.COLLECTIONS.forEach(function (c) { (copy[c] || []).forEach(function (e) { e.m = nw; if (c === "stories") e.h = []; }); });
      copy.tombs = {};
      data.docs.push(M.normDoc(copy));
    });
    data = M.normData(data);
    save();
    if (AT.folders && fromId) {
      var f = AT.folders.folderOf(fromId);
      if (f) AT.folders.place(list.map(function (c) { return c.id; }), f);
    }
    return list.map(function (c) { return c.id; });
  }
  AT.addCopies = addCopies;

  function deleteDoc(id) {
    var d = findDoc(id);
    if (!d) return;
    var go = function (files) { removeDocs([id], files); };
    askFiles([id], t("del.one", { name: docTitle(d) }), go, function () { go(null); });
  }

  // removes a design without asking or offering undo (a Canva
  // re-import replacing its earlier copy)
  function dropDoc(id) {
    var d = findDoc(id);
    if (!d) return false;
    data.dt[id] = Math.max(now(), M.maxM(d));
    data = M.normData(data);
    save();
    if (AT.prefs.doc === id) { AT.prefs.doc = null; savePrefs(); }
    renderHome();
    return true;
  }
  AT.dropDoc = dropDoc;

  // stay: added without opening it (several files at once, io.js)
  function addDoc(d, stay) {
    if (AT.folders) AT.folders.created(d.id);
    data.docs.push(d);
    data = M.normData(data);
    save();
    if (!stay) openDoc(d.id);
  }
  function createDoc(opts) { addDoc(AX.newDesign(opts, now())); }
  // several new designs at once (the release kit, kit.js): into folder
  // fid ("" = none), then Home shows that folder
  function addDocs(list, fid) {
    if (!list.length) return;
    list.forEach(function (d) { data.docs.push(d); });
    data = M.normData(data);
    save();
    if (AT.folders && fid) { AT.folders.place(list.map(function (d) { return d.id; }), fid); AT.folders.open(fid); }
    if (AT.doc) goHome(); else renderHome();
  }
  AT.createDoc = createDoc; AT.addDoc = addDoc; AT.addDocs = addDocs;
  // The designs with these ids are kept once stored: on the disk written
  // and read back, else in localStorage. Those that could not be stored
  // leave data again (an import batch counts only what is kept).
  // → Promise of the ids kept
  AT.keepStored = function (ids) {
    ids = (ids || []).filter(function (id) { return findDoc(id); });
    if (!ids.length) return Promise.resolve([]);
    function drop(lost) {
      if (!lost.length) return;
      data.docs = data.docs.filter(function (d) { return lost.indexOf(d.id) < 0; });
      data = M.normData(data);
    }
    if (disk) {
      if (!diskReady) return Promise.resolve(ids);
      return disk.persist(data, true).then(function () {
        var lost = ids.filter(function (id) { return !disk.pathOf(id); });
        drop(lost);
        disk.writeIndex(data);
        return ids.filter(function (id) { return lost.indexOf(id) < 0; });
      });
    }
    if (saveNow()) return Promise.resolve(ids);
    drop(ids);
    saveNow();
    return Promise.resolve([]);
  };

  function openDoc(id) {
    var d = findDoc(id);
    if (!d) return;
    // A newer model level (setup.ext.mv): never opened, so never written here.
    if (M.needsNewer(d)) { toast(t("unk.doc")); return; }
    AT.doc = d;
    undoStack = []; redoStack = []; gesture = null;
    AT.prefs.doc = id; savePrefs();
    $("home").hidden = true;
    $("editor").hidden = false;
    $("ed-name").textContent = docTitle(d);
    T.load(AT.draw.fontKeys(d)).then(function () { emit("fonts"); }, function () {});
    emit("open");
    contNote();
  }
  AT.openDoc = openDoc;

  // CONT-1 W4: tell the shell which design is open (continue.js keeps the
  // reference and the name only, never the picture). On opening, and once
  // at the first tap or key after the start; nothing before that, so a
  // restored design never hides the one from the other device.
  var contLive = false;
  function contNote() {
    if (!contLive) return;
    try {
      var W = window.parent !== window ? window.parent.orosContinue : null;
      if (W && AT.doc) W.note("atelier", { target: { doc: AT.doc.id }, title: docTitle(AT.doc) });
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

  function goHome() {
    AT.endGesture();
    emit("close");
    AT.doc = null;
    AT.prefs.doc = null; savePrefs();
    $("editor").hidden = true;
    $("home").hidden = false;
    renderHome();
  }
  AT.goHome = goHome;

  // ---------- Menus, popovers, dialogs ----------
  var menuClose = null;
  function place(m, anchor) {
    var r = anchor.getBoundingClientRect();
    var mw = m.offsetWidth, mh = m.offsetHeight;
    var x = Math.min(window.innerWidth - mw - 8, Math.max(8, r.left + r.width / 2 - mw / 2));
    var y = r.bottom + 6;
    if (y + mh > window.innerHeight - 8) y = Math.max(8, r.top - mh - 6);
    m.style.left = x + "px"; m.style.top = y + "px";
  }
  function armClose(m) {
    setTimeout(function () {
      menuClose = function (e) {
        if (e.type === "keydown" && e.key !== "Escape") return;
        if (e.type !== "keydown" && m.contains(e.target)) return;
        closeMenu();
      };
      document.addEventListener("pointerdown", menuClose, true);
      document.addEventListener("keydown", menuClose, true);
    }, 0);
  }
  AT.menu = function (anchor, items) {
    closeMenu();
    var m = $("menu");
    m.innerHTML = "";
    m.className = "menu";
    items.forEach(function (it) {
      if (it.hide) return;
      if (it.sep) { m.appendChild(el("div", "menu-sep")); return; }
      var b = el("button", "menu-item" + (it.danger ? " danger" : "") + (it.on ? " on" : ""), it.label);
      b.type = "button";
      b.setAttribute("role", "menuitem");
      if (it.disabled) b.disabled = true;
      b.addEventListener("click", function () { closeMenu(); it.fn(); });
      m.appendChild(b);
    });
    m.hidden = false;
    place(m, anchor);
    var first = m.querySelector("button:not([disabled])");
    if (first) first.focus();
    armClose(m);
  };
  // A small panel next to a button (sliders, pickers).
  AT.popover = function (anchor, build) {
    closeMenu();
    var m = $("menu");
    m.innerHTML = "";
    m.className = "menu pop";
    build(m, closeMenu);
    m.hidden = false;
    place(m, anchor);
    armClose(m);
  };
  function closeMenu() {
    var m = $("menu");
    if (!m.hidden) { m.hidden = true; AT.endGesture(); }
    if (menuClose) {
      document.removeEventListener("pointerdown", menuClose, true);
      document.removeEventListener("keydown", menuClose, true);
      menuClose = null;
    }
  }
  AT.closeMenu = closeMenu;

  AT.openDialog = function (title, build, wide) {
    var d = $("dlg");
    if (d.open) d.close();
    d.innerHTML = "";
    d.className = "dlg" + (wide ? " wide" : "");
    d.appendChild(el("h2", "dlg-title", title));
    var body = el("div", "dlg-body");
    d.appendChild(body);
    function close() { if (d.open) d.close(); }
    build(body, close);
    d.showModal();
    var f = d.querySelector("input, select, button.primary");
    if (f) f.focus();
    return close;
  };

  AT.prompt = function (title, value, done) {
    AT.openDialog(title, function (body, close) {
      var inp = el("input", "inp");
      inp.type = "text"; inp.value = value || ""; inp.maxLength = 120;
      body.appendChild(inp);
      var act = el("div", "dlg-actions");
      var c = el("button", "btn", t("btn.cancel")); c.type = "button";
      var o = el("button", "btn primary", t("btn.ok")); o.type = "button";
      c.addEventListener("click", close);
      o.addEventListener("click", function () { close(); done(inp.value); });
      inp.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); o.click(); } });
      act.appendChild(c); act.appendChild(o);
      body.appendChild(act);
      setTimeout(function () { inp.select(); }, 0);
    });
  };

  AT.confirm = function (title, okLabel, done) {
    AT.openDialog(title, function (body, close) {
      var act = el("div", "dlg-actions");
      var c = el("button", "btn", t("btn.cancel")); c.type = "button";
      var o = el("button", "btn primary", okLabel || t("btn.ok")); o.type = "button";
      c.addEventListener("click", close);
      o.addEventListener("click", function () { close(); done(); });
      act.appendChild(c); act.appendChild(o);
      body.appendChild(act);
    });
  };

  // Custom size: px for screens, mm for print.
  function customSize() {
    AT.openDialog(t("custom.title"), function (body, close) {
      var unit = "px";
      var seg = el("div", "seg");
      var row = el("div", "grid2");
      function fld(lbl, v) {
        var f = el("label", "fld");
        f.appendChild(el("span", "fld-lbl", lbl));
        var i = el("input", "inp num");
        i.type = "number"; i.inputMode = "decimal"; i.value = v;
        f.appendChild(i);
        row.appendChild(f);
        return i;
      }
      var w = fld(t("custom.w"), 1080), h = fld(t("custom.h"), 1080);
      var hint = el("p", "hint");
      function setUnit(u) {
        unit = u;
        [].forEach.call(seg.children, function (b) { b.classList.toggle("on", b.dataset.u === u); });
        var lim = AT.PRESETS.custom[u];
        hint.textContent = t("custom.range", { a: lim[0], b: lim[1], u: u });
        if (u === "mm") { w.value = 210; h.value = 297; } else { w.value = 1080; h.value = 1080; }
      }
      ["px", "mm"].forEach(function (u) {
        var b = el("button", "seg-btn", t("custom." + u));
        b.type = "button"; b.dataset.u = u;
        b.addEventListener("click", function () { setUnit(u); });
        seg.appendChild(b);
      });
      body.appendChild(seg); body.appendChild(row); body.appendChild(hint);
      setUnit("px");
      var act = el("div", "dlg-actions");
      var c = el("button", "btn", t("btn.cancel")); c.type = "button";
      var o = el("button", "btn primary", t("btn.create")); o.type = "button";
      c.addEventListener("click", close);
      o.addEventListener("click", function () {
        var lim = AT.PRESETS.custom[unit];
        var wv = parseFloat(String(w.value).replace(",", ".")), hv = parseFloat(String(h.value).replace(",", "."));
        if (!(wv >= lim[0] && wv <= lim[1] && hv >= lim[0] && hv <= lim[1])) { hint.classList.add("warn"); return; }
        close();
        var mm = unit === "mm";
        createDoc({ name: t("doc.untitled"), w: mm ? M.fromUnit(wv, "mm") : wv, h: mm ? M.fromUnit(hv, "mm") : hv, unit: unit });
      });
      act.appendChild(c); act.appendChild(o);
      body.appendChild(act);
    });
  }

  // ---------- 6. Sync slice + palette ----------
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
    emit("palette");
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
    api.registerSlice("atelier", sliceGet, sliceSet, STORAGE_KEY, M.mergeData);
  }

  function sliceGet() { return disk ? disk.sliceGet(data) : M.normData(data); }   // canonical copy (R26)

  function sliceSet(incoming) {
    if (!incoming || typeof incoming !== "object" || !Array.isArray(incoming.docs)) return;
    if (disk) {
      // R6: a pull never marks dirty (the files are Vault's)
      if (!diskReady) { diskPulls.push(incoming); return; }
      var r = disk.absorb(data, incoming);
      diskApply(r.data, r.changed);
      return;
    }
    var before = JSON.stringify(data);
    var openId = AT.doc ? AT.doc.id : null;
    var openBefore = AT.doc ? JSON.stringify(AT.doc) : null;
    window.__orosSyncApi._suppress = true;   // R6: a pull never marks dirty
    try {
      data = M.normData(incoming);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
    } finally {
      window.__orosSyncApi._suppress = false;
    }
    if (JSON.stringify(data) === before) return;
    if (openId) {
      var d = findDoc(openId);
      if (!d) { toast(t("toast.gone")); goHome(); return; }
      AT.doc = d;
      if (JSON.stringify(d) !== openBefore) emit("remote");
    } else renderHome();
  }

  // ---------- 7. Boot ----------
  function applyI18n() {
    document.documentElement.lang = LANG;
    [].forEach.call(document.querySelectorAll("[data-i18n]"), function (n) {
      n.textContent = t(n.getAttribute("data-i18n"));
    });
    $("home-search").placeholder = t("home.search");
    $("home-search").setAttribute("aria-label", t("home.search"));
  }

  function wireHome() {
    $("btn-custom").addEventListener("click", customSize);
    $("btn-import").addEventListener("click", function () {
      var items = [
        { label: t("imp.file"), fn: AT.io.importAny },
        { label: t("imp.disk"), fn: AT.io.importDisk },
        { label: t("imp.folder"), fn: AT.io.importFolder }
      ];
      if (AT.canva) items.push({ label: t("imp.canva"), fn: AT.canva.open });
      AT.menu($("btn-import"), items);
    });
    $("home-search").addEventListener("input", renderHome);
    // Contract Β: forward Ctrl+Alt+Shift shortcuts to the shell (capture)
    document.addEventListener("keydown", function (e) {
      if (!(e.ctrlKey || e.metaKey) || !e.altKey || !e.shiftKey) return;
      var p = null;
      try { p = window.parent; } catch (err) { return; }
      if (!(p && p !== window && p.orosShortcuts &&
            typeof p.orosShortcuts.handle === "function")) return;
      if (p.orosShortcuts.handle(e)) e.stopPropagation();
    }, true);
    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") { AT.endGesture(); AT.flush(); }
    });
    window.addEventListener("pagehide", function () { AT.endGesture(); AT.flush(); });
    A.onChange(function () { thumbs = {}; if (!AT.doc) renderHome(); });
  }

  function boot() {
    load();
    loadPrefs();
    applyI18n();
    registerSync();
    inheritPalette();
    watchPalette();
    wireHome();
    emit("boot");
    loadDisk().then(function () { return T.load(T.allKeys()); }).then(function () {
      $("loading").hidden = true;
      if (AT.prefs.doc && findDoc(AT.prefs.doc)) openDoc(AT.prefs.doc);
      else renderHome();
      takeSearchTarget();
    }, function () {
      $("loading").hidden = true;
      toast(t("toast.fontFail"));
      renderHome();
      takeSearchTarget();
    });
  }

  // Universal search deep link (shell __orosOpenAt / __orosTakeTarget): target { doc }.
  // Opens the design (leaving the one that is open through Home, so a
  // gesture in progress ends). Unknown id → no-op; nothing happens
  // while a dialog is open. Before the fonts are in, it waits.
  var searchReady = false, searchLater = null;
  function openSearchTarget(tg) {
    if (!searchReady) { searchLater = tg; return; }
    // { openFile: { token } }: a file from the system's "Open with"
    // (shell fileopen.js), taken once, then Home › Import.
    // { editedPicture: { key, path, w, h } }: a picture back from Photo
    // Lab ("Edit picture", BR-PL-EDIT, editpic.js)
    if (tg && tg.editedPicture) {
      if (AT.editPic) AT.editPic.back(tg.editedPicture);
      return;
    }
    // { newPicture: { path, w, h, name } }: a picture from Mockups
    // ("Open in Atelier", BR-MK-AT, editpic.js) becomes a new design
    if (tg && tg.newPicture) {
      if (AT.mockup) AT.mockup.fromPicture(tg.newPicture);
      return;
    }
    // { newTemplate: { guides, art, w, h, bleed, name } }: the cover
    // sheet from Mockups' Print tab (BR-MK-TPL, editpic.js)
    // { newRecipe: { app, nm, steps } }: an automation drafted by the
    // Assistant or sent from another app (recipes/share.js) opens in
    // the editor; it is saved only on Save and runs only on Run.
    if (tg && tg.newRecipe) {
      if (AT.recipes && AT.recipes.draft) AT.recipes.draft(tg.newRecipe);
      return;
    }
    // { edit: { key, chat, docs, steps } } / { editUndo: { key, tok } }:
    // the Assistant's commands after the user pressed Apply on its card
    // (assist.js, AS-EDIT), and their Undo
    if (tg && (tg.edit || tg.editUndo)) {
      if (AT.assist) { if (tg.edit) AT.assist.edit(tg.edit); else AT.assist.undo(tg.editUndo); }
      return;
    }
    // { releaseKit: { title, sub, author, line, price, imprint, quote,
    // img } }: Publishing's release kit (kit.js, wave P9); asks first
    if (tg && tg.releaseKit) {
      if (AT.kit) AT.kit.make(tg.releaseKit);
      return;
    }
    if (tg && tg.newTemplate) {
      if (AT.mockup && AT.mockup.fromTemplate) AT.mockup.fromTemplate(tg.newTemplate);
      return;
    }
    if (tg && tg.openFile) {
      if (document.querySelector("dialog[open]")) return;
      var f = takeOpenFile(tg.openFile);
      if (!f) return;
      if (AT.doc) goHome();
      AT.io.openFile(f);
      return;
    }
    var id = tg && typeof tg.doc === "string" ? tg.doc : null;
    if (!id || !findDoc(id)) return;
    if (document.querySelector("dialog[open]")) return;
    if (AT.doc && AT.doc.id === id) return;
    if (AT.doc) goHome();
    openDoc(id);
  }
  function takeOpenFile(o) {
    try {
      var p = window.parent;
      if (!o || typeof o.token !== "string" || !p || p === window || typeof p.__orosTakeFile !== "function") return null;
      return p.__orosTakeFile(o.token);
    } catch (e) { return null; }
  }
  window.__orosOpenAt = openSearchTarget;
  function takeSearchTarget() {
    searchReady = true;
    if (searchLater) { var later = searchLater; searchLater = null; openSearchTarget(later); return; }
    try {
      if (window.parent && window.parent !== window &&
          typeof window.parent.__orosTakeTarget === "function") {
        var pending = window.parent.__orosTakeTarget("atelier");
        if (pending) openSearchTarget(pending);
      }
    } catch (e) {}
  }

  document.addEventListener("DOMContentLoaded", boot);
})();
