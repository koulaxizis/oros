// ===== NOTIFICATIONS MODULE — BOOTSTRAP =====
(function () {
  const VERSION = '1.0.0';
  const LOG_PREFIX = '[orOS][notifs]';

  // ——— Configuration constants ———
  // (The valid positions are the keys of the map in getPositionStyles.)

  // Palette vars ONLY — follows every skin. Hardcoded hex would
  // break on Adwaita/Ubuntu/Mint etc. (scToast doctrine)
  const TOAST_STYLES = {
    oros:   { border: 'var(--accent)', borderRadius: 8,  padding: '12px 16px', bg: 'var(--panel-bg)' },
    dunst:  { border: 'var(--border)', borderRadius: 4,  padding: '10px 14px', bg: 'var(--panel-bg)', fontWeight: 400 },
    plasma: { border: 'var(--accent)', borderRadius: 12, padding: '14px 18px', bg: 'var(--panel-bg)', fontWeight: 600 },
    gnome:  { border: 'var(--accent)', borderRadius: 12, padding: '16px 20px', bg: 'var(--panel-bg)', boxShadow: '0 4px 12px var(--shadow, rgba(0,0,0,0.3))' }
  };

  const SOUNDS = { none: null, bell: 440, ding: 880, chime: 660 }; // Hz frequencies

  // Wave 6 — single source of truth for per-app toggles (the
  // shell's settings section renders from getKnownApps — no more
  // mirrored arrays). "time" (alarms) and "system" (sync/version/
  // sc results) joined the toggleable universe: suppression is a
  // user decision there too.
  const KNOWN_APPS = ['calendar', 'cycle', 'mood', 'todo', 'habits', 'time', 'system', 'weather', 'notes', 'quote', 'contacts', 'files', 'kanban', 'prompter', 'storage', 'spreadsheet', 'minimalism', 'television', 'plants', 'water', 'budget', 'health', 'garage', 'stock', 'petcare', 'feeds', 'travel', 'baby', 'chores', 'timesheet', 'shelf', 'mail', 'today', 'diary', 'stickies', 'crm', 'invoices', 'shop', 'newsletter', 'maps', 'meals', 'flashcards', 'together', 'household', 'typing', 'automations', 'gamecenter', 'discover', 'programs'];

  // ——— Runtime state ———
  // NOT-R3: intervalId/pendingToasts/lastFireTimestamp removed —
  // dead fields (sweeps piggyback the shell clock tick; dedup is
  // the dedupKey scan in emitCandidate).
  let state = {
    ready: false,
    slice: null,
    audioCtx: null
  };

  // ===== TOAST STACK — GNOME-STYLE STACKING =====
  // One container at top-right; each fireToast appends a node,
  // never replaces. Newest slides in at the top, older shift down.
  // Max 5 visible; excess fade out but stay mounted (queue).
  var TOAST_STACK_MAX_VISIBLE = 5;
  var toastStack = null;
  var toastQueue = [];   // ordered, newest first

  // ——— Logger helper ———
  function log(...args) {
    console.log(LOG_PREFIX, ...args);
  }
  function err(...args) {
    console.error(LOG_PREFIX, 'ERROR:', ...args);
  }

  // ===== WEB AUDIO PRESETS (zero external deps) =====
  function getAudioContext() {
    if (!state.audioCtx) {
      try {
        state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      } catch (e) {
        log('Web Audio not supported');
        return null;
      }
    }
    return state.audioCtx;
  }

  function playTone(freqHz, type = 'sine', durationSec = 0.3) {
    const ctx = getAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freqHz;
    // FIX: state.settings never existed — the volume lives in the
    // slice. Use getSetting so the persisted volume is honored.
    gain.gain.setValueAtTime(getSetting('soundVolume', 0.7), now);
    gain.gain.exponentialRampToValueAtTime(0.01, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec);
  }

  // ===== SLICE MANAGEMENT (oros-notifs) =====
  function loadSlice() {
    try {
      const raw = localStorage.getItem('oros-notifs');
      state.slice = raw ? JSON.parse(raw) : { ver: 1, settings: defaultSettings(), items: [], meta: { lastSweep: 0 }, appToggles: {} };

      // NT-4: REPAIR a partial slice, never reset it. A stored slice
      // without appToggles / items / meta (older bundle, interrupted
      // write) used to throw two lines below and land in the catch,
      // which replaced the whole inbox and every setting with defaults.
      if (!state.slice || typeof state.slice !== 'object' || Array.isArray(state.slice)) {
        state.slice = { ver: 1 };
      }
      if (!Array.isArray(state.slice.items)) state.slice.items = [];
      if (!state.slice.appToggles || typeof state.slice.appToggles !== 'object') state.slice.appToggles = {};
      if (!state.slice.meta || typeof state.slice.meta !== 'object') state.slice.meta = { lastSweep: 0 };

      // Initialize appToggles for known apps (KNOWN_APPS is the one
      // truth — the shell renders its toggle list from it too)
      KNOWN_APPS.forEach(app => {
        if (typeof state.slice.appToggles[app] !== 'boolean') {
          state.slice.appToggles[app] = true;
        }
      });

      // Migrate legacy settings
      if (!state.slice.settings) {
        state.slice.settings = defaultSettings();
      }

      saveSliceThrottled();
    } catch (e) {
      err('Failed to load slice, resetting', e);
      state.slice = { ver: 1, settings: defaultSettings(), items: [], meta: { lastSweep: 0 }, appToggles: {} };
      saveSliceThrottled();
    }
  }

  function defaultSettings() {
    return {
      enabled: true,
      position: 'bottom-right',
      style: 'oros',
      sound: 'none',
      soundVolume: 0.7,
      duration: 5000,
      settingsRev: 1,   // LWW clock for the settings object (merge: max wins)
      quietHours: { enabled: false, from: '22:00', quietHoursStart: 22, to: '08:00', quietHoursEnd: 8 }
    };
  }

  // FLUSH now — used by beforeunload AND notifSliceSet (a
  // setTimeout(0) would never run before the page dies; a pull-fed
  // merge must be on disk before the next tick).
  function saveSliceNow() {
    clearTimeout(state._saveTimer);
    try {
      localStorage.setItem('oros-notifs', JSON.stringify(state.slice));
      return true;
    } catch (e) {
      err('Failed to save slice', e);
      return false;
    }
  }

  function saveSliceThrottled(delay = 1000) {
    clearTimeout(state._saveTimer);
    state._saveTimer = setTimeout(saveSliceNow, delay);
  }

  // User-initiated mutation → the sync engine must know. NEVER call
  // from notifSliceSet — pull → set → push would loop (shellSliceSet
  // lesson).
  function noteChange() {
    if (window.orosSync && typeof window.orosSync.markDirty === 'function') {
      window.orosSync.markDirty();
    }
  }

  function getSetting(key, defaultVal) {
    return state.slice?.settings?.[key] ?? defaultVal;
  }

  function setSetting(key, value) {
    if (!state.slice.settings) state.slice.settings = defaultSettings();
    // NT-2: no change → no stamp, no dirty flag (R27).
    if (JSON.stringify(state.slice.settings[key]) === JSON.stringify(value)) return;
    state.slice.settings[key] = value;
    state.slice.settings.settingsRev = nextSettingsRev();
    noteChange();          // user action → sync engine must know
    saveSliceThrottled(500);
    // Position is visual, not data — apply immediately to the live
    // stack (applyStackPositions no-ops until the stack exists).
    if (key === 'position') applyStackPosition();
  }

  // FOCUS-1: focus modes are written WITHOUT moving settingsRev. They
  // carry their own stamps (focus.js merge), so turning a mode on here
  // never makes this device's whole settings object win over a sound
  // or position changed meanwhile on another device.
  function setFocus(value) {
    if (!state.slice) return false;
    if (!state.slice.settings) state.slice.settings = defaultSettings();
    if (JSON.stringify(state.slice.settings.focus) === JSON.stringify(value)) return true;
    state.slice.settings.focus = value;
    noteChange();
    saveSliceThrottled(500);
    return true;
  }

  // NT-2: the settings clock. It used to count (+1): two devices that
  // each changed something ended on the SAME number with different
  // content. Wall-clock ms, kept monotonic — the later change wins,
  // and every old counter value is smaller than any timestamp.
  function nextSettingsRev() {
    var cur = (state.slice.settings && typeof state.slice.settings.settingsRev === 'number')
      ? state.slice.settings.settingsRev : 0;
    return Math.max(cur + 1, Date.now());
  }
  
    // ===== SCHEDULER ENGINE — HYBRID PULL-DESIGN =====
  
  function bootSweep() {
    if (!state.ready || !getSetting('enabled', true)) return;
    
    log('Boot sweep starting...');
    const now = Date.now();
    
    // Catch-up: fire everything missed since last boot
    const missedItems = state.slice.items.filter(item => {
      if (item.firedAt) return false; // Already fired somewhere
      if (!getAppToggle(item.ns)) return false; // Disabled app
      // Silent period (focus mode, summary): it arrived in the quiet, so
      // it never pops up later either (FOCUS-1 F4, stamped as handled).
      if (quietFor(item.ns, now)) { item.firedAt = now; return false; }
      // Wave 1B — badge fallback rule: an unread item older than
      // 24h is too late for a toast — waking the whole screen for
      // yesterday's reminder is noise, not service. It stays in the
      // inbox and drives the badge ONLY (the catch-up loop below
      // then stamps firedAt so it is never rescanned). Honest
      // contract: badge presence = "you have history to review".
      if (now - (item.createdAt || 0) > 24 * 60 * 60 * 1000) {
        item.firedAt = item.createdAt;   // mark scanned, never toast
        return false;
      }
      
      return true;
    });

    // Fire all missed items
    missedItems.forEach(item => fireToast(item, true));
    
    // Mark as fired in local state
    missedItems.forEach(item => {
      if (!item.firedAt) {
        item.firedAt = now;
      }
    });

    state.slice.meta.lastSweep = now;
    saveSliceThrottled(500);
    updateBadge();
    
    log(`Boot sweep complete: ${missedItems.length} items fired`);
  }

  function scheduledSweep() {
    if (!state.ready || !getSetting('enabled', true)) return;
    
    const now = Date.now();
    const lastSweep = state.slice.meta.lastSweep || 0;
    const cooldown = 60 * 1000; // 60 seconds minimum
    
    if (now - lastSweep < cooldown) return; // Throttle

    // 1. PRUNE EXPIRED ITEMS
    pruneExpiredItems();
    
    state.slice.meta.lastSweep = now;
    saveSliceThrottled(500);
    updateBadge();
  }

  // Do Not Disturb is a focus mode since FOCUS-1 (focus.js, decision
  // D2): dnd() = { on, until, id } of ANY running mode (the bar's
  // crossed bell, the Automations chime), setDnd("on"|ms|false)
  // starts or stops the Do Not Disturb mode (shared by all devices,
  // D1). The old device-local "oros-dnd" key is read only once, by
  // migrateDnd(), and then removed. Without focus.js (an older
  // cached shell) the old key still works as before.
  const DND_KEY = 'oros-dnd';
  function oldDnd(now) {
    let raw = null;
    try { raw = localStorage.getItem(DND_KEY); } catch (e) {}
    if (raw === 'on') return { on: true, until: 0 };
    const n = Number(raw);
    if (raw && isFinite(n) && n > (now || Date.now())) return { on: true, until: n };
    return { on: false, until: 0 };
  }
  function focusApi() {
    var F = window.orosFocus;
    return (F && typeof F.silent === 'function') ? F : null;
  }
  function getDnd(now) {
    var F = focusApi();
    if (!F || !state.slice) return oldDnd(now);
    var a = F.active(now || Date.now());
    return a ? { on: true, until: a.until || 0, id: a.id } : { on: false, until: 0 };
  }
  function setDnd(v) {
    var F = focusApi();
    if (F && state.slice) {
      if (v === 'on' || v === true) F.start('dnd', { until: 0 });
      else if (typeof v === 'number' && isFinite(v) && v > Date.now()) F.start('dnd', { until: Math.floor(v) });
      else F.stop();
    } else {
      try {
        if (v === 'on' || v === true) localStorage.setItem(DND_KEY, 'on');
        else if (typeof v === 'number' && isFinite(v) && v > Date.now()) localStorage.setItem(DND_KEY, String(Math.floor(v)));
        else localStorage.removeItem(DND_KEY);
      } catch (e) {}
    }
    updateBadge();
  }
  // A Do Not Disturb still running from before focus modes becomes the
  // Do Not Disturb mode (once; the key is removed either way).
  function migrateDnd() {
    var F = focusApi();
    if (!F) return;
    var old = oldDnd(Date.now());
    var had = false;
    try { had = localStorage.getItem(DND_KEY) !== null; } catch (e) {}
    if (!had) return;
    if (old.on && !F.active()) F.start('dnd', { until: old.until });
    try { localStorage.removeItem(DND_KEY); } catch (e) {}
  }
  // The ONE silence rule: a running focus mode that does not allow
  // this app (focus.js; quiet hours are the Sleep mode's schedule),
  // else the old rule. Silent = inbox + badge, no pop-up, no sound.
  function quietFor(ns, now) {
    // GAMEMODE-1: a fullscreen game in Game mode (shell.js, this device)
    try { if (typeof window.__orosGameQuiet === 'function' && window.__orosGameQuiet()) return true; } catch (e) {}
    var F = focusApi();
    if (F && state.slice) {
      try { return F.silent(ns, now); } catch (e) {}
    }
    // focus.js loads with the late bundle (after the desktop is drawn).
    // Until then a running manual mode keeps EVERY app quiet (the safe
    // side: nothing is lost, it all waits in the bell).
    try {
      var fa = state.slice && state.slice.settings && state.slice.settings.focus && state.slice.settings.focus.act;
      if (fa && typeof fa.id === 'string' && fa.id && (!fa.until || fa.until > now)) return true;
    } catch (e) {}
    return isQuietHour(now);
  }

  function isQuietHour(now) {
    if (oldDnd(now).on) return true;
    const qh = getSetting('quietHours', {});
    if (!qh.enabled) return false;
    
    const hour = new Date(now).getHours();
    const start = qh.quietHoursStart ?? 22;
    const end = qh.quietHoursEnd ?? 8;
    
    if (start <= end) {
      // Normal range (e.g., 08:00–22:00)
      return hour >= start && hour < end;
    } else {
      // Overnight range (e.g., 22:00–08:00 crosses midnight)
      return hour >= start || hour < end;
    }
  }

  function pruneExpiredItems() {
    const now = Date.now();
    const beforeCount = state.slice.items.length;
    // One rule for the sweep AND the sync merge (itemGone) — if they
    // disagreed, a pruned item would come back with every pull.
    state.slice.items = state.slice.items.filter(item => !itemGone(item, now));
    
    if (state.slice.items.length !== beforeCount) {
      log(`Pruned ${beforeCount - state.slice.items.length} expired items`);
    }
  }

  function getAppToggle(appNs) {
    return state.slice?.appToggles?.[appNs] ?? true;
  }
  
  function setAppToggle(appNs, enabled) {
    if (!state.slice.appToggles) state.slice.appToggles = {};
    if (state.slice.appToggles[appNs] === enabled) return;   // NT-2: no change
    state.slice.appToggles[appNs] = enabled;
    // NT-2: the toggles travel WITH the settings object (newer
    // settingsRev wins both). This path never moved the rev, so a
    // toggle changed on one device could never win on another.
    if (!state.slice.settings) state.slice.settings = defaultSettings();
    state.slice.settings.settingsRev = nextSettingsRev();
    noteChange();          // N1: toggle = user data — must travel (same
                           // dirty contract as setSetting/markAsRead;
                           // notifSliceSet never passes through here,
                           // so no pull → set → push loop is possible)
    saveSliceThrottled(500);
  }

  // Visibility change hook for mobile catch-up
  function onVisibilityChange() {
    if (document.visibilityState === 'visible') {
      // Immediate sweep on wake
      log('Page became visible — immediate sweep');
      setTimeout(() => {
        scheduledSweep(); // Defer slightly to avoid blocking paint
      }, 100);
    }
  }
  
    // ===== TOAST EMITTER — CENTRALIZED =====

  // Stack discipline — runs on EVERY membership change (add AND
  // remove). Without the remove-path call, a demoted toast stayed
  // opacity:0/pointer-events:none forever as its seniors closed.
  function applyStackLimits() {
    toastQueue.forEach((t, i) => {
      if (i < TOAST_STACK_MAX_VISIBLE) {
        t.style.opacity = '1';
        t.style.transform = 'translateY(0)';
        t.style.pointerEvents = 'auto';
      } else {
        t.style.opacity = '0';
        t.style.transform = 'translateY(-10px)';
        t.style.pointerEvents = 'none';
      }
    });
  }

  // ===== NOTIF-OS — THE COMPUTER'S OWN NOTIFICATIONS =====
  // Private apps: the computer's notification names the app only ("New
  // notification"), unless the owner allows their text (Settings ›
  // Notifications). Locked apps always stay without text (APPLOCK-1).
  var PRIVATE_NS = ['passwords', 'diary', 'mood', 'cycle', 'health', 'baby', 'mail', 'assistant', 'fitness'];
  function osPrivate(item) {
    if (!item) return true;
    if (lockHidesNs(item.ns, true)) return true;
    return PRIVATE_NS.indexOf(item.ns) >= 0 && getSetting('osShowPrivate', false) !== true;
  }
  function osText(item) {
    if (osPrivate(item)) return { title: lockAppName(item.ns), body: lockNotice() };
    return { title: shownTitle(item, true), body: shownBody(item, true) };
  }
  // The background orOS of the tray (headless, ?gate-host=<nonce>): it
  // has no screen, so every notice it makes goes to the computer.
  // GATE-PHONE GP-3: the orOS Android app's hidden orOS (user agent
  // orOSGateHost/1) is the same kind of page; the app answers
  // /__oros/notify itself and shows the notices as the phone's own.
  var BG = { n: '', on: false, phone: false };
  (function () {
    try {
      var m = /[?&]gate-host=([A-Za-z0-9_-]{16,64})(?:&|$)/.exec(location.search || '');
      var ua = navigator.userAgent || '';
      BG.phone = !!(m && /\borOSGateHost\/1\b/.test(ua));
      if (m && (/HeadlessChrome/.test(ua) || BG.phone)) BG.n = m[1];
    } catch (e) {}
  })();
  function lookingAt() {
    if (BG.n) return false;
    try { return document.visibilityState === 'visible' && document.hasFocus(); } catch (e) { return true; }
  }
  // The launcher of orOS on the computer (oros-portable /__oros/notify).
  var desk = { ok: false, at: 0 };
  function deskOrigin() {
    try { return /^http:\/\/(localhost|127\.0\.0\.1):47800$/.test(String(location.origin || '')); } catch (e) { return false; }
  }
  function deskCheck() {
    if ((!deskOrigin() && !BG.phone) || typeof fetch !== 'function') return;
    var now = Date.now();
    if (now - desk.at < 60000) return;
    desk.at = now;
    fetch('/__oros/notify', { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (o) { desk.ok = !!(o && o.ok === true); }, function () { desk.ok = false; });
  }
  var APP_RE = /^[a-z0-9-]{1,40}$/;
  function deskSend(item, tx) {
    var app = item && typeof item.ns === 'string' && item.ns !== 'system' && APP_RE.test(item.ns) && !lockHidesNs(item.ns, true) ? item.ns : '';
    if (BG.phone) {
      // The app reads no POST body: a GET to the app itself (never sent
      // unless the app answered {ok:true} to deskCheck, so it never
      // reaches the web server). A private notice carries no link.
      var q = '?n=' + encodeURIComponent(BG.n) + '&title=' + encodeURIComponent(String(tx.title || 'orOS').slice(0, 63)) +
        '&body=' + encodeURIComponent(String(tx.body || '').slice(0, 250)) + '&app=' + encodeURIComponent(app) +
        '&tag=' + encodeURIComponent(String(item.dedupKey || '').slice(0, 160)) +
        (!osPrivate(item) && typeof item.deepLink === 'string' && item.deepLink.length <= 200 ? '&link=' + encodeURIComponent(item.deepLink) : '');
      return fetch('/__oros/notify' + q, { cache: 'no-store', credentials: 'same-origin' })
        .then(function (r) { return r.ok ? r.json().then(function (o) { if (!o || o.ok !== true) desk.ok = false; return !!(o && o.ok); }) : false; },
          function () { desk.ok = false; return false; });
    }
    var body = JSON.stringify({ title: String(tx.title || 'orOS'), body: String(tx.body || ''), app: app, tag: String(item.dedupKey || '').slice(0, 160) });
    return fetch('/__oros/notify', { method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Oros-Notify': '1' }, body: body })
      .then(function (r) {
        if (r.status === 503) desk.ok = false;   // the tray went away: the browser's own until the next check
        return r.ok;
      }, function () { desk.ok = false; return false; });
  }
  // Wave 6 — the browser's own notification: ONLY when permission was
  // ALREADY granted (the module never asks; Calendar Save and alarms do).
  // tag = dedupKey → the OS coalesces dupes.
  function webNotify(item, tx, toast) {
    if (BG.n || !('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      var wn = new Notification('orOS — ' + tx.title, {
        body: tx.body,
        tag: item.dedupKey || undefined
      });
      // A click on the OS notification lands where the in-tab one
      // does (it used to only focus the tab, Chris 2026-10-13).
      wn.onclick = function () {
        window.focus();
        try { wn.close(); } catch (e2) {}
        openTarget(item);
        markItemRead(item);
        if (toast && toast.parentNode) toast.remove();
      };
    } catch (e) { /* in-tab toast stands alone */ }
  }
  // Reminders with orOS closed (NOTIF-OS wave 2): the tray says
  // "notifyHost" when it runs this background orOS for them. A window
  // that wants the profile makes it "yield": the notices are on disk
  // by then (saveSliceNow), and after a short wait it says bye so the
  // tray can end it (unless the Gate, running here too, says it).
  // Settings: the switch of the tray's background orOS for reminders
  // (oros-portable /__oros/gate-host "notify"). → { can, on } or null
  // (no answer). Without the switch, `why` says what Settings tells
  // instead (PUSH-DESK, 2026-11-30): "update" (a launcher older than
  // 0.10.0), "usb" (orOS USB: its window never closes) or "none"
  // (Portable that is not installed, or several orOS users).
  function bgPhone() {
    try { var P = window.orosPhone; return P && P.gateHost && typeof P.gateHost.info === 'function' && P.gateHost.info() ? P.gateHost : null; } catch (e) { return null; }
  }
  function bgState() {
    // GP-3: in the orOS Android app, its hidden orOS (phone: true)
    var ph = BG.n ? null : bgPhone();
    if (ph) { var g = ph.info(); return Promise.resolve({ can: true, on: !!g.notify, phone: true }); }
    if (!deskOrigin() || typeof fetch !== 'function') return Promise.resolve(null);
    var off = function (why) { return { can: false, on: false, why: why }; };
    return fetch('/__oros/gate-host', { cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) {
        if (r.status === 404) return { old: true };
        return r.ok ? r.json() : null;
      })
      .then(function (o) {
        if (o && o.old === true) return off('update');
        if (!o || typeof o.can !== 'boolean') return null;
        if (o.can !== true) return off('none');
        if (o.bg !== true) return off('usb');
        if (typeof o.notify !== 'boolean') return off('update');
        return { can: true, on: o.notify === true };
      }, function () { return null; });
  }
  function bgSet(on) {
    var ph = BG.n ? null : bgPhone();
    if (ph && typeof ph.setNotify === 'function') {
      // must be called inside the tap (the app's link opens for "on")
      return ph.setNotify(!!on).then(function (g) { return !!(g && g.notify === !!on); }, function (e) { var x = new Error(String(e && e.message || 'gh-fail')); throw x; });
    }
    if (typeof fetch !== 'function') return Promise.resolve(false);
    return fetch('/__oros/gate-host', { method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Oros-Gate': '1' }, body: JSON.stringify({ notify: !!on }) })
      .then(function (r) { return r.ok; }, function () { return false; });
  }
  function bgStart() {
    if (!BG.n || typeof fetch !== 'function') return;
    var url = '/__oros/gate-host?n=' + encodeURIComponent(BG.n);
    var get = function () {
      return fetch(url, { cache: 'no-store', credentials: 'same-origin' }).then(function (r) { return r.ok ? r.json() : null; }, function () { return null; });
    };
    get().then(function (h) {
      if (!h || h.notifyHost !== true) return;
      BG.on = true;
      var t = setInterval(function () {
        get().then(function (h2) {
          if (h2 && !h2.yield && h2.notifyHost === true) return;
          clearInterval(t);
          BG.on = false;
          saveSliceNow();
          var gate = window.orosGate;
          var gateHere = false;
          try { gateHere = !!(gate && gate.host && gate.host.active()); } catch (e) {}
          if (gateHere) return;   // the Gate says bye for both
          setTimeout(function () { fetch(url + '&bye=1', { cache: 'no-store', credentials: 'same-origin' }).then(null, function () {}); }, 6000);
        });
      }, 2000);
    });
  }

  function fireToast(item, isCatchUp = false) {
    if (!state.ready) return;
    
    const styleName = getSetting('style', 'oros');
    const style = TOAST_STYLES[styleName] || TOAST_STYLES.oros;
    const soundType = getSetting('sound', 'none');
    const duration = getSetting('duration', 5000);
    
    // Update item's firedAt
    if (!item.firedAt) item.firedAt = Date.now();
    
    // Build toast DOM
    const toast = document.createElement('div');
    toast.className = 'oros-toast';
    toast.setAttribute('role', 'alert');
    toast.setAttribute('aria-live', 'polite');
    
    // Apply style inline — palette vars via TOAST_STYLES (A1)
    // NOTE: NO fixed positioning — the stack handles location.
    Object.assign(toast.style, {
      backgroundColor: style.bg,
      border: `2px solid ${style.border}`,
      borderRadius: `${style.borderRadius}px`,
      padding: style.padding,
      fontFamily: 'Nunito, sans-serif',
      fontWeight: style.fontWeight,
      color: 'var(--text)',
      cursor: 'pointer',
      opacity: '0',
      transition: 'opacity 0.3s ease, transform 0.3s ease',
      boxShadow: '0 4px 12px var(--shadow, rgba(0,0,0,0.3))',
      maxWidth: '400px',
      pointerEvents: 'auto',
      transform: 'translateY(-10px)',   // slide-in from above
      willChange: 'transform, opacity'
    });
    
    // Inner content (optional action button — transient undo pattern)
    var hasAction = item.action && typeof item.action.label === 'string' &&
                    typeof item.action.fn === 'function';
    toast.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:start;">
        <div style="flex:1; min-width:0;">
          <div style="font-weight:600; margin-bottom:4px; white-space:normal;">${escapeHtml(shownTitle(item))}</div>
          <div style="font-size:0.9em; opacity:0.9; white-space:normal;">${escapeHtml(shownBody(item))}</div>
        </div>
        <div style="display:flex; align-items:center;">
          ${hasAction ? `<button class="notif-action" style="background:none; border:none; color:var(--accent); font-size:0.95em; font-weight:700; cursor:pointer; padding:8px 0 8px 12px; line-height:1;">${escapeHtml(item.action.label)}</button>` : ''}
          <button class="notif-dismiss" aria-label="${escapeHtml(window.t('notifs.dismiss'))}"
            style="background:none; border:none; color:var(--text); font-size:1.2em; cursor:pointer; padding:8px 0 8px 12px; line-height:1; align-self:stretch; display:flex; align-items:center;">✕</button>
        </div>
      </div>
    `;
    
    // Action button (undo-style): runs the callback, never the deep link
    if (hasAction) {
      toast.querySelector('.notif-action').addEventListener('click', (e) => {
        e.stopPropagation();
        try { item.action.fn(); }
        catch (actErr) { err('Action callback failed', actErr); }
        markItemRead(item);
        toast.remove();
      });
    }

    // Click → deep link via the REAL per-app bridges (A7 router)
    toast.addEventListener('click', (e) => {
      if (e.target.classList.contains('notif-dismiss')) return;
      if (e.target.classList.contains('notif-action')) return;
      openTarget(item);
      // Mark as read
      markItemRead(item);
      toast.remove();
    });
    
    // Dismiss button
    toast.querySelector('.notif-dismiss').addEventListener('click', (e) => {
      e.stopPropagation();
      markItemRead(item);
      toast.remove();
    });
    
    // Auto-remove (undo-bearing toasts get an extended window —
    // an undo that vanishes in 5s is a cruel joke)
    const actDuration = item.action ? Math.max(duration, 8000) : duration;
    const timerId = setTimeout(() => {
      if (toast.parentNode) toast.remove();
    }, actDuration);
    
    // Sound (if enabled) — NOT-R4: transient toasts are instant
    // feedback to a click the user JUST made; a chime on "Working…"
    // is noise, not information.
    if (soundType !== 'none' && item.type !== 'transient') {
      // "rt:<id>": a Ringtone Composer melody (stickies/host.js,
      // window.orosMelodies), at most 8 s; a deleted one chimes
      if (/^rt:[A-Za-z0-9_-]{1,64}$/.test(soundType) && window.orosMelodies) {
        window.orosMelodies.play(soundType.slice(3), function () { playTone(SOUNDS.chime, 'sine', 0.2); }, 8);
      } else if (SOUNDS[soundType]) {
        playTone(SOUNDS[soundType], 'sine', 0.2);
      }
    }
    
    // Wave 6 — native Web Notification: OS-level deliverability when
    // the tab is backgrounded/minimized (mobile pain point). ONLY
    // when permission was ALREADY granted — the module never asks
    // (legal ask sites stay: Calendar Save, alarms). Catch-up
    // toasts stay in-tab only: waking the OS for yesterday's
    // history is noise. tag = dedupKey → the OS coalesces dupes.
    // Wave 10 — transient toasts stay in-tab too: they are feedback
    // to an action the user JUST took (they're looking at the
    // screen) — waking the OS would be noise, not service.
    // BR-PHONE v3: in the Android app the phone rings reminders it was
    // given (orosPhone.handles) itself; a second OS one would double it.
    var phoneRings = false;
    try { phoneRings = !!(window.orosPhone && window.orosPhone.handles && window.orosPhone.handles(item.dedupKey)); } catch (e) {}
    // NOTIF-OS (Chris 2026-11-28): "On the device's notifications" can
    // switch both computer paths off. Under orOS on the computer (the
    // launcher at localhost:47800) the notice goes to the tray, which
    // shows it as the system's own; only when nobody is looking at this
    // window (the in-tab toast is enough then), and the browser's own
    // notification stays the fallback. Private apps go without text.
    if (!isCatchUp && item.type !== 'transient' && !phoneRings && getSetting('osNotify', true) !== false) {
      var osTx = osText(item);
      if (desk.ok) {
        if (!lookingAt()) {
          deskSend(item, osTx).then(function (sent) { if (!sent) webNotify(item, osTx, toast); });
        }
      } else {
        webNotify(item, osTx, toast);
      }
    }

    // Append to stack FIRST (newest-first) — must precede the
    // observer, which attaches to the stack itself.
    if (!toastStack) {
      ensureToastStack();
      applyStackPosition();
    }
    toastStack.insertBefore(toast, toastStack.firstChild);
    toastQueue.unshift(toast);

    // Cleanup timer on removal — observing the STACK (the toast's
    // real parent), not document.body: a removed toast mutates the
    // stack's childList, never body's. The old body observer never
    // fired — the queue never shrank, detached nodes piled up.
    const observer = new MutationObserver(() => {
      if (!toast.parentNode) {
        clearTimeout(timerId);
        observer.disconnect();
        const idx = toastQueue.indexOf(toast);
        if (idx !== -1) toastQueue.splice(idx, 1);
        applyStackLimits();   // promote the next hidden toast up
      }
    });
    observer.observe(toastStack, { childList: true });
    
    // Enforce visibility limit — excess fade out but stay mounted.
    // pointerEvents RESTORED for visible ones (a toast demoted
    // from index ≥5 would otherwise stay click-dead forever).
    // The opacity 0→1 flip right after insertion doubles as the
    // slide-in animation (transition covers it — the removed rAF
    // fought this loop and resurrected hidden toasts).
    applyStackLimits();
    
    log(`Toast fired: ${shownTitle(item, true)}`);
  }
  
    // ===== DEEP LINK ROUTER — shell reality =====
  // There is NO generic window.__orosOpenX — each app owns its own
  // bridge (verified bridges: __orosOpenContact / __orosOpenCycle /
  // __orosOpenMood). deepLink format: "ns:type:id" — we route by
  // namespace. Apps without a bridge yet (calendar, Wave 1B+):
  // navigation no-ops gracefully, the badge/inbox still works.
  var DL_BRIDGES = {
    // NOT-R2: uniform typeof guards — a stale cached shell.js must
    // no-op a deep link gracefully, never throw. (habits/quote already
    // had the guard; the rest were one TypeError away from a dead click.)
    contacts: function (id) { if (typeof window.__orosOpenContact === 'function') window.__orosOpenContact(id); },
    cycle:    function (id) { if (typeof window.__orosOpenCycle === 'function') window.__orosOpenCycle(id); },
    mood:     function (id) { if (typeof window.__orosOpenMood === 'function') window.__orosOpenMood(id); },
    // Wave 1B — "calendar:<evId>:<YYYY-MM-DD>": TWO-part payload
    // (event id + occurrence date). The shell bridge accepts both
    // (evId, ymd) args and the full string; we pass the pair.
    calendar: function (evId, ymd) { if (typeof window.__orosOpenCalendar === 'function') window.__orosOpenCalendar(evId, ymd); },
    // Wave 6/#T3 — "time:<pane>": alarm/timer notifications land on
    // the corresponding tab of the Time app.
    time:     function (pane) { if (typeof window.__orosOpenTime === 'function') window.__orosOpenTime(pane); },
    // Wave 7/#TD4 — "todo:<listId>": due-task notifications land
    // on that list's tab in the To-Do app.
    todo:     function (listId) { if (typeof window.__orosOpenTodo === 'function') window.__orosOpenTodo(listId); },
    // Wave 8/#TH2 — "habits:<offsetDays>": check-in reminders navigate
    // the week view to the relevant period (0 = current week anchor)
    habits:   function (offStr) { if (typeof window.__orosOpenHabits === 'function') window.__orosOpenHabits(offStr); },
    // Weather unification — "weather:open": informational notifications
    // (fetch failures / morning briefing). Payload-agnostic by design:
    // the app has no panes to target, a plain open is the whole job.
    weather:  function () { if (typeof window.__orosOpenWeather === 'function') window.__orosOpenWeather(); },
    // Wave 13 — "quote:<id>": due-date notifications open the quote
    // in the editor. Guarded until the shell bridge ships.
    quote:    function (id) { if (typeof window.__orosOpenQuote === 'function') window.__orosOpenQuote(id); },
    // Invoices wave 2 — "invoices:<docId>": the due / overdue reminder
    // opens that document. Generic shell deep link, no own bridge.
    invoices: function (id) { if (typeof window.__orosOpenAt === 'function') window.__orosOpenAt('invoices', { invoice: String(id) }); },
    // Wave 2 — "minimalism:today:<ymd>": daily ritual reminder opens
    // the app on that exact date. Payload = bare ymd ("today" is
    // context, same shape as "mood:entry:<id>"). The shell bridge
    // stages via sessionStorage when the app is closed; the
    // receiver validates the ymd format (never garbage).
    minimalism: function (ymd) { if (typeof window.__orosOpenMinimalism === 'function') window.__orosOpenMinimalism(ymd); },
    // Wave 3/#6 — "television:channel:<id>": stream-failure
    // notifications reopen the channel. The shell bridge accepts
    // a bare string id (wrapped into { channelId } internally).
    television: function (id) { if (typeof window.__orosOpenTelevision === 'function') window.__orosOpenTelevision(id); },
    // Stock — "stock:reorder" (several products) or "stock:<itemId>".
    stock:    function (target) {
      if (typeof window.__orosOpenAt !== 'function') return;
      window.__orosOpenAt('stock', target === 'reorder' ? { view: 'reorder' } : { item: String(target || '') });
    },
    // Meal Planner — "meals:pantry": the best-before reminder opens the
    // Pantry tab. Generic shell deep link, no own bridge.
    meals:    function (what) {
      if (what === 'pantry' && typeof window.__orosOpenAt === 'function') window.__orosOpenAt('meals', { pantry: true });
    },
    // Budget — "budget:sub:<recId>": a subscription reminder opens
    // Recurring › Subscriptions with that entry. Generic shell deep link.
    budget:   function (id) {
      // LIMIT-NOTE: "budget:o" / "budget:i" / "budget:all" = this month's list
      if ((id === 'o' || id === 'i' || id === 'all') && typeof window.__orosOpenAt === 'function') { window.__orosOpenAt('budget', { list: id }); return; }
      if (/^[a-z0-9]{1,24}$/.test(String(id)) && typeof window.__orosOpenAt === 'function') window.__orosOpenAt('budget', { sub: String(id) });
    },
    // Storage — "storage:<itemId>" (warranty / return-by reminder) or
    // "storage:lent" (several items due back). Generic shell deep link.
    storage:  function (target) {
      if (typeof window.__orosOpenAt !== 'function') return;
      window.__orosOpenAt('storage', target === 'lent' ? { view: 'lent' } : { id: String(target || '') });
    },
    // Files Documents (DOCS-1 W3) — "files:doc:<id>" (one document) or
    // "files:soon" (several: the "expires soon" list).
    files:    function (target) {
      if (typeof window.__orosOpenAt !== 'function') return;
      var id = String(target || '');
      window.__orosOpenAt('files', /^d-[0-9a-z_-]{1,41}$/.test(id) ? { doc: id } : { docs: 'soon' });
    },
    // Garage — "garage:upcoming" (reminder) or "garage:<id>".
    garage:   function (target) { if (typeof window.__orosOpenGarage === 'function') window.__orosOpenGarage(target); },
    // Pet Health Book — "petcare:today" (daily reminder) or "petcare:<petId>".
    petcare:  function (target) { if (typeof window.__orosOpenPetcare === 'function') window.__orosOpenPetcare(target); },
    // Travel — "travel:<tripId>" (evening-before / departure reminders).
    travel:   function (id) { if (typeof window.__orosOpenTravel === 'function') window.__orosOpenTravel(id); },
    // Reader — "feeds:item:<itemId>": a new article (watched words or a
    // feed with notifications on). Generic shell deep link, no own bridge.
    feeds:    function (id) { if (typeof window.__orosOpenAt === 'function') window.__orosOpenAt('feeds', { item: id }); },
    // Plant Care — "plants:today" (daily reminder) or "plants:<plantId>".
    plants:   function (target) { if (typeof window.__orosOpenPlants === 'function') window.__orosOpenPlants(target); },
    // Chore Wheel — "chores:today" (daily reminder) or "chores:<YYYY-MM-DD>".
    chores:   function (target) { if (typeof window.__orosOpenChores === 'function') window.__orosOpenChores(target); },
    // Together — "together:<relId>": the morning notice opens that relationship.
    together: function (id) { if (typeof window.__orosOpenAt === 'function') window.__orosOpenAt('together', { rel: String(id || '') }); },
    // Household — "household:<box>": a join request or a change in that household.
    household: function (id) { if (typeof window.__orosOpenAt === 'function') window.__orosOpenAt('household', { box: String(id || '') }); },
    // orOS Gate (5.78.00) — "gate:changes": Claude changed something; land on Settings › Claude (orOS Gate), where the changes and Undo are.
    // GATE-INBOX (2026-11-29): "gate:asks" lands on the Waiting approvals list.
    gate: function (what) { if (typeof window.__orosOpenAt === 'function') window.__orosOpenAt('settings', { section: 'services', item: what === 'asks' ? 'gate-wait' : 'gate' }); },
    // "system:open:<appId>": plain open of an app (SY-D3 notice —
    // opening the app is what merges its waiting changes).
    // "system:open:settings/<section>": Settings at that section (A72
    // sync notices: Backups for a full store, Sync for a sign-in).
    system:   function (id) {
      var m = /^settings\/([a-z]+)$/.exec(String(id));
      if (m) { if (typeof window.__orosOpenAt === 'function') window.__orosOpenAt('settings', { section: m[1] }); return; }
      if (typeof window.__orosOpenApp === 'function') window.__orosOpenApp(id);
    },
    // Help — "help:<topicId>": the update notice opens "What's new".
    help:     function (topic) {
      if (window.orosHelp && typeof window.orosHelp.open === 'function' && /^[a-z0-9-]+$/.test(String(topic))) window.orosHelp.open('t/' + topic);
    },
    // Health — "health:<kind>" (reminder → a new reading of that kind).
    health:   function (kind) { if (typeof window.__orosOpenHealth === 'function') window.__orosOpenHealth(kind); },
    // Podcasts — "podcasts:ep:<episodeId>": a new episode of a show with
    // notices on. Generic shell deep link, no own bridge.
    podcasts: function (id) { if (typeof window.__orosOpenAt === 'function') window.__orosOpenAt('podcasts', { ep: id }); },
    // Media Shelf — "shelf:item:<itemId>": the daily reading reminder
    // opens the title it names. Generic shell deep link, no own bridge.
    shelf:    function (id) { if (typeof window.__orosOpenAt === 'function') window.__orosOpenAt('shelf', { item: id }); },
    // CRM — "crm:<followUpId>": a due follow-up opens its editor.
    // Generic shell deep link, no own bridge.
    crm:      function (id) { if (typeof window.__orosOpenAt === 'function') window.__orosOpenAt('crm', { fup: String(id) }); },
    // One-Sentence Diary — "diary:day:<YYYY-MM-DD>": the evening
    // reminder opens that day to write. Generic shell deep link.
    diary:    function (ymd) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(ymd)) && typeof window.__orosOpenAt === 'function') window.__orosOpenAt('diary', { day: String(ymd) });
    },
    // Mail — "mail:msg:<acctId>.<uid>": a new message in an Inbox
    // (mail/notify.js) opens it. Generic shell deep link, no own bridge.
    // Today — "today:<YYYY-MM-DD>": the daily summary notice opens
    // the Today tab (it is built afresh when it opens).
    today:    function (ymd) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(ymd)) && typeof window.__orosOpenAt === 'function') window.__orosOpenAt('today', { day: String(ymd) });
    },
    // Automations — "automations:run:<ruleId>@<when>": a run with steps
    // opens the step (one) or the run sheet (several), through
    // automations/host.js; "automations:open" just opens the app.
    // <when> is a time (YYYYMMDD[HH[MM]]) for a rule on a clock, or
    // "s" + a base-36 hash for a rule that follows something happening
    // (core.js matches: webhook, notice, Kanban, file...). AUTO-TAP
    // (Chris 2026-12-27): only the first shape was let through, so a tap
    // on every "something happened" notice did nothing; a key of neither
    // shape now opens the app instead of nothing.
    automations: function (key) {
      var open = function () { if (typeof window.__orosOpenAt === 'function') window.__orosOpenAt('automations', null); };
      if (key === 'open') { open(); return; }
      var A = window.orosAutomations;
      if (/^[A-Za-z0-9_-]{1,64}@(\d{8,12}|s[0-9a-z]{1,13})$/.test(String(key)) && A && typeof A.openRun === 'function') A.openRun(String(key));
      else open();
    },
    // Assistant routines (AS-RT) — "assistant:chat:<chat id>": a run's
    // notice opens the routine's own conversation.
    assistant: function (id) {
      if (/^c[a-z0-9]{6,40}$/.test(String(id)) && typeof window.__orosOpenAt === 'function') window.__orosOpenAt('assistant', { chat: String(id) });
    },
    // Sticky Notes — "stickies:<noteId>": a ring opens the desktop
    // with that note in front (its editor on a phone).
    stickies: function (id) { if (typeof window.__orosOpenStickies === 'function') window.__orosOpenStickies(String(id)); },
    // Kanban — "kanban:<board>/<column>/<card>": the due-cards reminder
    // opens its earliest card.
    kanban:   function (p) {
      var k = String(p).split('/');
      if (k.length === 3 && typeof window.__orosOpenKanbanCard === 'function') window.__orosOpenKanbanCard(k[0], k[1], k[2]);
    },
    // Maps — "maps:park": the parking reminder shows the parked car.
    maps:     function (what) {
      if (what === 'park' && typeof window.__orosOpenAt === 'function') window.__orosOpenAt('maps', { park: true });
    },
    mail:     function (p) {
      var m = /^([a-z0-9]{6,40})\.(\d{1,10})$/.exec(String(p));
      if (m && typeof window.__orosOpenAt === 'function') window.__orosOpenAt('mail', { acct: m[1], folder: 'INBOX', uid: +m[2] });
    },
    // NOTIF-ACT — "programs:act:<slot>": a program's notice on orOS USB
    // (Claude desktop, Steam…) that offers a default action. A press asks
    // the System extension to invoke it (the program opens what the
    // notice is about, e.g. Claude's thread, and its window comes
    // forward). Only on the computer it appeared on: a synced copy
    // elsewhere says where to open it.
    programs: function (slot) { deskAct(String(slot)); }
  };

  // NOTIF-ACT: the slots this computer's programs posted (this device
  // only, never synced: a slot means nothing on another computer).
  var DESK_ACT_KEY = 'oros-notif-desk-acts';
  var DESK_ACT_RE = /^[0-9a-z]{1,16}-[0-9]{1,10}$/;
  function deskActs() {
    try {
      var l = JSON.parse(localStorage.getItem(DESK_ACT_KEY) || '[]');
      return Array.isArray(l) ? l.filter(function (x) { return typeof x === 'string' && DESK_ACT_RE.test(x); }) : [];
    } catch (e) { return []; }
  }
  function deskActKeep(slot) {
    var l = deskActs().filter(function (x) { return x !== slot; });
    l.push(slot);
    try { localStorage.setItem(DESK_ACT_KEY, JSON.stringify(l.slice(-200))); } catch (e) {}
  }
  function deskSay(key) {
    var txt = typeof window.t === 'function' ? window.t(key) : key;
    transientToast({ ns: 'programs', title: txt, body: '' });
  }
  var deskActSeq = 0;
  function deskAct(slot) {
    if (!DESK_ACT_RE.test(slot)) return;
    var here = document.documentElement.getAttribute('data-oros-desk-act') === '1';
    if (!here || deskActs().indexOf(slot) < 0) { deskSay('notif.progAway'); return; }
    var id = 'a' + (++deskActSeq) + '-' + Date.now().toString(36);
    var done = false;
    function onDone(e) {
      var r = null;
      try { r = JSON.parse(String((e && e.detail) || '')); } catch (x) { return; }
      if (!r || r.id !== id) return;
      done = true;
      document.removeEventListener('oros-desk-act-done', onDone);
      if (!r.ok) deskSay(r.gone ? 'notif.progGone' : 'notif.progAway');
    }
    document.addEventListener('oros-desk-act-done', onDone);
    setTimeout(function () { if (!done) document.removeEventListener('oros-desk-act-done', onDone); }, 15000);
    document.dispatchEvent(new CustomEvent('oros-desk-act', { detail: JSON.stringify({ act: slot, id: id }) }));
  }

  function openTarget(item) {
    if (!item || typeof item.deepLink !== 'string') return false;
    var parts = item.deepLink.split(':');   // "cycle:entry:e_123"
    // Own keys only: a synced or imported item whose namespace is
    // "constructor" / "__proto__" must not reach Object.prototype.
    var bridge = Object.prototype.hasOwnProperty.call(DL_BRIDGES, parts[0]) ? DL_BRIDGES[parts[0]] : null;
    if (typeof bridge !== 'function') return false;
    // Wave 1B — calendar carries a two-part payload: the event id
    // AND the occurrence date ("calendar:<evId>:<ymd>"). All other
    // namespaces keep the single-id contract (parts[2]).
    if (parts[0] === 'calendar' && parts.length >= 3) {
      bridge(parts[1], parts[2]);
      return true;
    }
    // Two shapes reach the single-payload bridges: "ns:type:id"
    // (parts[2] — the type is context, the id is the target) and
    // the SHORT "ns:target" (parts[1] IS the target: "mood:checkin",
    // "time:alarms"). The short form used to silently no-op (#N1) —
    // "mood:checkin" never reached __orosMoodOpen. Three-part wins
    // when present; two-part fills the gap.
    var payload = parts.length >= 3 ? parts[2]
                : parts.length === 2 ? parts[1]
                : null;
    if (!payload) return false;
    bridge(payload);
    return true;   // a window or app is opening: callers close their popup
  }


  // DOCK-CLEAR (Chris 2026-11-22): toasts keep clear of a pinned Dock at
  // any edge. launcher.js sets --tb-h (bottom), --ld-sl/--ld-sr/--ld-st
  // (left/right/top) only while a pinned Dock is shown; 0 otherwise.
  var T_TOP = 'calc(48px + env(safe-area-inset-top,0px) + var(--ld-st,0px))';
  var T_BOTTOM = 'calc(20px + var(--tb-h,0px) + env(safe-area-inset-bottom,0px))';
  var T_LEFT = 'calc(20px + var(--ld-sl,0px))';
  var T_RIGHT = 'calc(20px + var(--ld-sr,0px))';
  function getPositionStyles(position) {
    const map = {
      'top-left': { top: T_TOP, left: T_LEFT, right: 'auto' },
      'top': { top: T_TOP, left: '50%', transform: 'translateX(-50%)', right: 'auto' },
      'top-right': { top: T_TOP, right: T_RIGHT, left: 'auto' },
      'right': { top: '50%', right: T_RIGHT, transform: 'translateY(-50%)', left: 'auto' },
      'bottom-right': { bottom: T_BOTTOM, right: T_RIGHT, left: 'auto', top: 'auto' },
      'bottom': { bottom: T_BOTTOM, left: '50%', transform: 'translateX(-50%)', right: 'auto', top: 'auto' },
      'bottom-left': { bottom: T_BOTTOM, left: T_LEFT, right: 'auto', top: 'auto' },
      'left': { top: '50%', left: T_LEFT, transform: 'translateY(-50%)', right: 'auto' }
    };
    return map[position] || map['bottom-right'];
  }

  // UPD-ELSE (Chris 2026-11-07): update notices sync between devices,
  // so the bell of a computer still on 5.44.01 said "orOS was updated
  // to v5.61.00" (another device's update) while its Settings showed
  // 5.44.01. A notice naming a NEWER version than the one running here
  // cannot be this device's own: say so, and which version runs here.
  function cmpVer(a, b) {
    var pa = String(a).split('.'), pb = String(b).split('.');
    for (var i = 0; i < Math.max(pa.length, pb.length); i++) {
      var x = parseInt(pa[i] || '0', 10) || 0, y = parseInt(pb[i] || '0', 10) || 0;
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  }
  // APPLOCK-1: a notice of a locked app shows only the app's name and
  // "New notification" while the app is locked (lock.js orosLock.apps);
  // set = true: whenever it is set as locked (what leaves the screen).
  function lockHidesNs(ns, set) {
    var L = window.orosLock;
    if (!ns || !L || !L.apps || typeof L.apps.allowed !== 'function') return false;
    try { return set ? !!L.apps.state(ns) : !L.apps.allowed(ns); } catch (e) { return true; }
  }
  function lockAppName(ns) {
    try { if (window.orosLock.apps.state(ns) === 'hide') return 'orOS'; } catch (e) {}   // W2: a hidden app is not named
    var k = 'app.' + ns, v = typeof window.t === 'function' ? window.t(k) : k;
    return v && v !== k ? v : ns;
  }
  function shownTitle(item, set) {
    if (item && lockHidesNs(item.ns, set)) return lockAppName(item.ns);
    if (item && item.ns === 'system' && item.type === 'update') return window.t('update.done');   // SW-Q1: this device's language
    return item ? item.title : '';
  }
  function lockNotice() {
    var s = typeof window.t === 'function' ? window.t('applock.notice') : '';
    return s && s !== 'applock.notice' ? s : 'New notification';
  }
  // An update notice naming a newer version than the one running here.
  function newerElsewhere(item) {
    if (!item || item.ns !== 'system' || item.type !== 'update') return false;
    var here = window.__orosAppVersion;
    var m = /^v(\d+(?:\.\d+)*)$/.exec(typeof item.body === 'string' ? item.body : '');
    return typeof here === 'string' && !!m && cmpVer(m[1], here) > 0;
  }
  // SW-Q1: "Update now" under such a notice (index.html orosUpdateNow).
  function updateNowText(state, reason) {
    return window.t(state === 'failed' ? 'update.now.' + ({ space: 1, network: 1, offline: 1 }[reason] ? reason : 'failed')
      : state === 'current' || state === 'system' || state === 'local' ? 'update.now.' + state : 'update.now.working');
  }
  window.orosUpdateNowText = updateNowText;
  function addUpdateNow(el) {
    if (!window.orosUpdateNow) return;
    var row = document.createElement('div'), btn = document.createElement('button'), msg = document.createElement('span');
    row.style.cssText = 'margin-top:8px;display:flex;flex-wrap:wrap;align-items:center;gap:8px';
    btn.type = 'button';
    btn.className = 'notif-update-now';
    btn.style.cssText = 'min-height:36px;padding:6px 14px;border-radius:8px;border:0;background:var(--accent);color:var(--accent-ink,#fff);font:inherit;cursor:pointer';
    btn.textContent = window.t('update.now');
    msg.setAttribute('role', 'status');
    msg.style.cssText = 'font-size:.85em;color:var(--text-dim);flex:1 1 160px';
    btn.onclick = function (e) {
      e.stopPropagation();
      btn.disabled = true;
      window.orosUpdateNow(function (st, why) {
        msg.textContent = updateNowText(st, why);
        btn.disabled = st === 'checking' || st === 'reloading' || st === 'system';
      });
    };
    row.append(btn, msg);
    el.appendChild(row);
  }

  function shownBody(item, set) {
    if (item && lockHidesNs(item.ns, set)) return lockNotice();
    var body = (item && typeof item.body === 'string') ? item.body : '';
    if (!item || item.ns !== 'system' || item.type !== 'update') return body;
    if (!newerElsewhere(item)) return body;
    var here = window.__orosAppVersion;
    var tail = window.t('update.elsewhere');
    if (!tail || tail === 'update.elsewhere') tail = 'on another device · this one runs v{v}';
    return body + ' · ' + tail.replace('{v}', here);
  }

  function escapeHtml(str) {
    const div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function markAsRead(id) {
    const item = state.slice.items.find(i => i.id === id);
    if (item && !item.readAt) {
      item.readAt = Date.now();
      noteChange();        // read state must travel to the cloud
      saveSliceThrottled(200);
      updateBadge();
    }
  }

  // NT-1: a toast holds the item object it was fired with. A sync
  // merge can replace that inbox entry by its twin from another
  // device (same dedupKey, other id) while the toast is still on
  // screen — look the entry up by id, then by dedupKey.
  function markItemRead(item) {
    if (!item) return;
    var hit = state.slice.items.find(i => i.id === item.id);
    if (!hit && item.dedupKey && item.type !== 'transient') {
      hit = state.slice.items.find(i => i.dedupKey === item.dedupKey);
    }
    if (hit) markAsRead(hit.id);
  }

  // ===== BADGE LOGIC — TASKBAR INTEGRATION =====

  function updateBadge() {
    const unreadCount = state.slice.items.filter(i => !i.readAt).length;
    // BADGE-1: the Dock and desktop shortcuts repaint their counts
    // (launcher.js listens; it debounces to one paint per frame).
    try { document.dispatchEvent(new CustomEvent('oros-notifs-changed')); } catch (e) {}
    
    // Find taskbar bell element
    const bellBtn = document.getElementById('oros-taskbar-bell');
    if (!bellBtn) return;
    
    let badge = bellBtn.querySelector('.notif-badge');
    
    if (unreadCount > 0) {
      if (!badge) {
        badge = document.createElement('span');
        badge.className = 'notif-badge';
        // NB1: badge stays INSIDE the 44×44 touch target (top:2px
        // instead of -4px) — an ancestor with overflow:hidden
        // (taskbar/tray in some browsers) was clipping the top
        // half of the count. In-bounds = unclippable everywhere.
        badge.style.cssText =
          'position:absolute;top:2px;right:2px;min-width:14px;height:14px;' +
          'background:var(--accent);color:var(--accent-ink, #fff);border-radius:9px;font-size:9px;' +
          'font-weight:700;display:flex;align-items:center;justify-content:center;' +
          'padding:0 3px;transition:transform 0.2s ease;line-height:1;';
        bellBtn.style.position = 'relative';
        bellBtn.appendChild(badge);
      }
      badge.setAttribute('aria-label',
        window.t('notifs.badge.aria').replace('{n}', String(unreadCount)));
      badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
      badge.style.transform = 'scale(1)';
    } else {
      if (badge) badge.remove();
    }
    
    // Toggle bell active state
    bellBtn.style.opacity = unreadCount > 0 ? '1' : '0.7';
  }

  // ===== NOTIF-GRP — GROUPS, FILTER AND FULL SIZE (Chris 2026-12-24) =====
  // Claude's notices (programs, NOTIF-USB) came in by the dozen and
  // buried the rest. The inbox now shows one group per source (an app,
  // or a program by its name: "Claude: …" → Claude), newest group first;
  // a group folds and unfolds with its header and remembers it. Above
  // the list: a filter by text (what the notice shows), a source and
  // "Unread only". A filter unfolds what it finds. The ⤢ button shows
  // the inbox in full size. Folding, full size and Unread only stay on
  // this device ("oros-notif-ui"); the text and source filter only
  // while the page is open. Nothing here changes the synced slice.
  const UI_KEY = 'oros-notif-ui';
  const panelView = { q: '', src: '' };
  function uiGet() {
    var o = null;
    try { o = JSON.parse(localStorage.getItem(UI_KEY)); } catch (e) {}
    if (!o || typeof o !== 'object') o = {};
    if (!o.c || typeof o.c !== 'object' || Array.isArray(o.c)) o.c = {};
    o.full = o.full === 1 ? 1 : 0;
    o.unread = o.unread === 1 ? 1 : 0;
    return o;
  }
  function uiSet(o) {
    // only the groups that may come back: at most 200 folded keys
    var keys = Object.keys(o.c).slice(-200), c = {};
    keys.forEach(function (k) { if (o.c[k] === 1) c[k] = 1; });
    try { localStorage.setItem(UI_KEY, JSON.stringify({ c: c, full: o.full, unread: o.unread })); } catch (e) {}
  }
  function tx(k, fb) {
    var v = typeof window.t === 'function' ? window.t(k) : k;
    return v && v !== k ? v : fb;
  }
  // The group of a notice: { key, label }. A locked app's notices keep
  // its name only (APPLOCK-1), a hidden app's say orOS.
  function groupOf(item) {
    var ns = item.ns || 'system';
    if (lockHidesNs(ns)) return { key: 'ns:' + ns, label: lockAppName(ns) };
    if (ns === 'programs') {
      var ti = String(item.title || ''), i = ti.indexOf(': ');
      var name = (i > 0 && i <= 80 ? ti.slice(0, i) : ti).trim();
      if (!name) name = tx('notifs.grp.programs', 'Programs');
      return { key: 'prog:' + name.toLowerCase(), label: name };
    }
    if (ns === 'system') return { key: 'ns:system', label: 'orOS' };
    if (ns === 'discover') return { key: 'ns:discover', label: tx('notifs.grp.discover', 'Weekly app suggestion') };
    return { key: 'ns:' + ns, label: lockAppName(ns) };
  }
  function foldText(v) {
    return String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  // Groups (newest first) with their items (newest first). Pure.
  function panelGroups(items) {
    var map = {}, list = [];
    items.slice().sort(function (a, b) { return b.createdAt - a.createdAt; }).forEach(function (item) {
      var g = groupOf(item);
      if (!map[g.key]) { map[g.key] = { key: g.key, label: g.label, items: [], unread: 0 }; list.push(map[g.key]); }
      map[g.key].items.push(item);
      if (!item.readAt) map[g.key].unread++;
    });
    return list;
  }
  function itemMatches(item, q) {
    if (!q) return true;
    return foldText(shownTitle(item) + '\n' + shownBody(item)).indexOf(q) >= 0;
  }

  function openNotificationPanel() {
    // Check if panel already exists
    let panel = document.getElementById('oros-notif-panel');
    if (panel) {
      // Close if already open
      panel.remove();
      updateBadge();
      return;
    }
    
    // Create panel — palette vars only (follows every skin)
    panel = document.createElement('div');
    panel.id = 'oros-notif-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', window.t('notifs.panel.title'));
    applyPanelSize(panel, uiGet().full);
    
    // Header
    const header = document.createElement('div');
    header.style.cssText = `
      padding: 10px 12px 10px 16px;
      border-bottom: 1px solid var(--border);
      display: flex;
      gap: 6px;
      align-items: center;
      flex: 0 0 auto;
    `;
    header.innerHTML = `
      <span style="font-weight:600;flex:1 1 auto;min-width:0;">${escapeHtml(window.t('notifs.panel.title'))}</span>
      <button id="notif-full" type="button" style="background:none;border:1px solid var(--border);border-radius:6px;color:var(--text);cursor:pointer;min-width:36px;min-height:32px;font-size:1em;line-height:1;"></button>
      <button id="notif-clear-all" style="background:none; border:none; color:var(--text-dim); cursor:pointer;min-height:32px;">${escapeHtml(window.t('notifs.clear'))}</button>
    `;
    panel.appendChild(header);

    const fullBtn = header.querySelector('#notif-full');
    const paintFull = () => {
      const on = uiGet().full === 1;
      fullBtn.textContent = on ? '\u2921' : '\u2922';
      const lab = on ? tx('notifs.small', 'Smaller') : tx('notifs.full', 'Full size');
      fullBtn.title = lab;
      fullBtn.setAttribute('aria-label', lab);
      fullBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    };
    paintFull();
    fullBtn.addEventListener('click', () => {
      const ui = uiGet();
      ui.full = ui.full === 1 ? 0 : 1;
      uiSet(ui);
      applyPanelSize(panel, ui.full);
      paintFull();
    });

    // Filter bar (NOTIF-GRP): text, source, Unread only, fold all
    const bar = document.createElement('div');
    bar.className = 'notif-filter';
    bar.style.cssText = 'padding:8px 12px;border-bottom:1px solid var(--border);display:flex;flex-wrap:wrap;gap:6px;flex:0 0 auto;';
    panel.appendChild(bar);
    
    // Items container FIRST (clear-all re-render targets THIS,
    // never the panel itself — otherwise the container duplicates)
    const itemsContainer = document.createElement('div');
    itemsContainer.className = 'notif-items';
    itemsContainer.style.cssText = 'flex: 1 1 auto; min-height: 0; overflow-y: auto;';
    panel.appendChild(itemsContainer);
    itemsContainer.__orosBar = bar;
    
    // Clear all handler: marks every notice read and closes the panel
    // (Chris 2026-11-08: nothing is left to look at once all is clear).
    header.querySelector('#notif-clear-all').addEventListener('click', () => {
      state.slice.items.forEach(item => { if (!item.readAt) item.readAt = Date.now(); });
      noteChange();        // read state must travel
      saveSliceThrottled(200);
      document.removeEventListener('click', closeOutside);
      closeNotificationPanel();   // also refreshes the badge
    });
    
    // Render items
    renderPanelItems(itemsContainer);
    
    // Close on outside click. A click on something the panel has just
    // re-drawn (a group header, Mark read) is no longer in the page by
    // the time it reaches here: it was inside, the panel stays.
    const closeOutside = (e) => {
      if (e.target && e.target.isConnected === false) return;
      if (!panel.contains(e.target)) {
        panel.remove();
        document.removeEventListener('click', closeOutside);
      }
    };
    setTimeout(() => document.addEventListener('click', closeOutside), 0);

    // NT-3: Escape closes the panel — and ONLY the panel. Capture
    // phase on window + stopPropagation: the shell's own Escape
    // handler (document, bubble) would otherwise ALSO return to the
    // desktop and close the running app while the panel stayed open.
    // Self-removing: whichever way the panel closed (bell, outside
    // click, Escape), the next Escape finds no panel and unhooks.
    const onEsc = (e) => {
      if (!document.body.contains(panel)) {
        window.removeEventListener('keydown', onEsc, true);
        return;
      }
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      panel.remove();
      document.removeEventListener('click', closeOutside);
      window.removeEventListener('keydown', onEsc, true);
      updateBadge();
    };
    window.addEventListener('keydown', onEsc, true);
    
    document.body.appendChild(panel);
  }

  // The shell closes the panel when the orOS menu opens (Chris
  // 2026-10-12): only one tray popup at a time. The panel's own
  // listeners unhook themselves once it is gone (see NT-3 above).
  function closeNotificationPanel() {
    const panel = document.getElementById('oros-notif-panel');
    if (!panel) return false;
    panel.remove();
    updateBadge();
    return true;
  }

  // Normal: the drop-down under the bell. Full size: the whole screen
  // under the top bar (at most 1100 px wide, centred).
  function applyPanelSize(panel, full) {
    var base = `
      position: fixed;
      top: calc(58px + env(safe-area-inset-top,0px));
      background: var(--panel-bg);
      color: var(--text);
      border: 1px solid var(--accent);
      border-radius: 8px;
      z-index: 10001;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      -webkit-backdrop-filter: blur(18px);
      backdrop-filter: blur(18px);
      box-shadow: 0 8px 32px var(--shadow, rgba(0,0,0,0.5));
    `;
    panel.style.cssText = base + (full ? `
      left: 12px;
      right: 12px;
      bottom: calc(12px + env(safe-area-inset-bottom,0px));
      width: min(1100px, calc(100vw - 24px));
      margin: 0 auto;
    ` : `
      right: 12px;
      width: min(380px, calc(100vw - 24px));
      max-height: min(560px, calc(100vh - 80px));
    `);
    panel.setAttribute('data-full', full ? '1' : '0');
  }

  function renderFilterBar(bar, container, groups) {
    if (!bar) return;
    var ui = uiGet();
    var focused = document.activeElement && bar.contains(document.activeElement) ? document.activeElement.getAttribute('data-f') : null;
    var caret = null;
    if (focused === 'q') { try { caret = document.activeElement.selectionStart; } catch (e) {} }
    bar.textContent = '';
    var ctl = 'min-height:34px;border:1px solid var(--border);border-radius:6px;background:var(--bg, transparent);color:var(--text);font:inherit;font-size:0.9em;';
    var q = document.createElement('input');
    q.type = 'search';
    q.setAttribute('data-f', 'q');
    q.placeholder = tx('notifs.filter.ph', 'Filter notifications');
    q.setAttribute('aria-label', q.placeholder);
    q.value = panelView.q;
    q.style.cssText = ctl + 'flex:1 1 100%;min-width:0;padding:0 10px;box-sizing:border-box;';
    // typing re-draws the list only: the field stays as it is (IME, caret)
    q.addEventListener('input', function () { panelView.q = q.value; renderPanelItems(container, true); });
    bar.appendChild(q);

    var sel = document.createElement('select');
    sel.setAttribute('data-f', 'src');
    sel.setAttribute('aria-label', tx('notifs.filter.src', 'Source'));
    sel.style.cssText = ctl + 'flex:1 1 140px;min-width:0;padding:0 6px;';
    var all = document.createElement('option');
    all.value = '';
    all.textContent = tx('notifs.filter.all', 'All sources');
    sel.appendChild(all);
    var known = false;
    groups.slice().sort(function (a, b) { return a.label.localeCompare(b.label); }).forEach(function (g) {
      var o = document.createElement('option');
      o.value = g.key;
      o.textContent = g.label + ' (' + g.items.length + ')';
      if (g.key === panelView.src) known = true;
      sel.appendChild(o);
    });
    if (!known) panelView.src = '';
    sel.value = panelView.src;
    sel.addEventListener('change', function () { panelView.src = sel.value; renderPanelItems(container); });
    bar.appendChild(sel);

    var mkBtn = function (f, label, pressed, onClick) {
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('data-f', f);
      b.textContent = label;
      if (pressed !== null) b.setAttribute('aria-pressed', pressed ? 'true' : 'false');
      b.style.cssText = ctl + 'flex:0 0 auto;padding:0 10px;cursor:pointer;' +
        (pressed ? 'border-color:var(--accent);background:var(--accent-soft, rgba(109,74,255,0.15));' : '');
      b.addEventListener('click', onClick);
      bar.appendChild(b);
      return b;
    };
    mkBtn('unread', tx('notifs.filter.unread', 'Unread only'), ui.unread === 1, function () {
      var u = uiGet(); u.unread = u.unread === 1 ? 0 : 1; uiSet(u); renderPanelItems(container);
    });
    var anyOpen = groups.some(function (g) { return ui.c[g.key] !== 1; });
    mkBtn('fold', anyOpen ? tx('notifs.foldAll', 'Fold all') : tx('notifs.unfoldAll', 'Unfold all'), null, function () {
      var u = uiGet();
      groups.forEach(function (g) { if (anyOpen) u.c[g.key] = 1; else delete u.c[g.key]; });
      uiSet(u); renderPanelItems(container);
    });

    if (focused) {
      var back = bar.querySelector('[data-f="' + focused + '"]');
      if (back) {
        try { back.focus(); if (focused === 'q' && caret !== null) back.setSelectionRange(caret, caret); } catch (e) {}
      }
    }
  }

  function renderPanelItems(container, keepBar) {
    // .slice() — sort() mutates; the live slice must stay untouched
    // (pure-read doctrine, same lesson as fdSliceGet)
    const items = state.slice.items.slice().sort((a, b) => b.createdAt - a.createdAt);
    const bar = container.__orosBar;
    
    if (items.length === 0) {
      if (bar) { bar.textContent = ''; bar.style.display = 'none'; }
      container.innerHTML =
        `<div style="padding:20px; text-align:center; color:var(--text-dim);">` +
        escapeHtml(window.t('notifs.empty')) + `</div>`;
      return;
    }
    if (bar) bar.style.display = 'flex';

    const ui = uiGet();
    const groups = panelGroups(items);
    if (!keepBar) renderFilterBar(bar, container, groups);
    const q = foldText(panelView.q.trim());
    const filtering = !!(q || panelView.src || ui.unread === 1);
    
    container.innerHTML = '';
    let shown = 0;
    groups.forEach(group => {
      if (panelView.src && group.key !== panelView.src) return;
      const its = group.items.filter(item => (ui.unread !== 1 || !item.readAt) && itemMatches(item, q));
      if (!its.length) return;
      shown++;
      // a filter unfolds what it found: nothing found stays hidden
      const folded = !filtering && ui.c[group.key] === 1;

      const sec = document.createElement('section');
      sec.className = 'notif-group';
      sec.setAttribute('data-group', group.key);
      const head = document.createElement('div');
      head.style.cssText = 'display:flex;align-items:center;gap:6px;padding:4px 8px 4px 4px;background:var(--bg-soft, rgba(127,127,127,0.08));border-bottom:1px solid var(--border);';
      const tog = document.createElement('button');
      tog.type = 'button';
      tog.className = 'notif-group-toggle';
      tog.setAttribute('aria-expanded', folded ? 'false' : 'true');
      tog.style.cssText = 'flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:8px;min-height:36px;background:none;border:none;color:var(--text);cursor:pointer;font:inherit;text-align:start;padding:0 8px;';
      const chev = document.createElement('span');
      chev.setAttribute('aria-hidden', 'true');
      chev.textContent = folded ? '\u25B8' : '\u25BE';
      chev.style.cssText = 'width:1em;flex:0 0 auto;color:var(--text-dim);';
      const name = document.createElement('span');
      name.textContent = group.label;
      name.style.cssText = 'font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;';
      const cnt = document.createElement('span');
      cnt.style.cssText = 'flex:0 0 auto;font-size:0.8em;color:var(--text-dim);';
      cnt.textContent = filtering && its.length !== group.items.length ? its.length + ' / ' + group.items.length : String(group.items.length);
      tog.appendChild(chev); tog.appendChild(name); tog.appendChild(cnt);
      if (group.unread) {
        const dot = document.createElement('span');
        dot.style.cssText = 'flex:0 0 auto;min-width:18px;height:18px;padding:0 5px;box-sizing:border-box;border-radius:9px;background:var(--accent);color:var(--accent-ink, #fff);font-size:0.75em;font-weight:700;display:inline-flex;align-items:center;justify-content:center;';
        dot.textContent = String(group.unread);
        dot.title = window.t('notifs.badge.aria').replace('{n}', String(group.unread));
        tog.appendChild(dot);
      }
      tog.addEventListener('click', () => {
        if (filtering) return;   // a filter keeps what it found open
        const u = uiGet();
        if (u.c[group.key] === 1) delete u.c[group.key]; else u.c[group.key] = 1;
        uiSet(u);
        renderPanelItems(container);
      });
      head.appendChild(tog);
      if (group.unread) {
        const rd = document.createElement('button');
        rd.type = 'button';
        rd.className = 'notif-group-read';
        rd.textContent = tx('notifs.grp.read', 'Mark read');
        rd.style.cssText = 'flex:0 0 auto;min-height:32px;background:none;border:none;color:var(--accent);cursor:pointer;font:inherit;font-size:0.85em;padding:0 6px;';
        rd.addEventListener('click', () => {
          const now = Date.now();
          group.items.forEach(item => { if (!item.readAt) item.readAt = now; });
          noteChange();        // read state must travel
          saveSliceThrottled(200);
          renderPanelItems(container);
          updateBadge();
        });
        head.appendChild(rd);
      }
      sec.appendChild(head);

      if (!folded) {
        const body = document.createElement('div');
        body.className = 'notif-group-items';
        its.forEach(item => body.appendChild(panelItem(item, container)));
        sec.appendChild(body);
      }
      container.appendChild(sec);
    });

    if (!shown) {
      const none = document.createElement('div');
      none.style.cssText = 'padding:20px; text-align:center; color:var(--text-dim);';
      none.textContent = tx('notifs.nomatch', 'Nothing matches the filter');
      container.appendChild(none);
    }
  }

  function panelItem(item, container) {
      const el = document.createElement('div');
      el.className = 'notif-item';
      el.style.cssText = `
        padding: 12px 16px;
        border-bottom: 1px solid var(--border);
        cursor: pointer;
        opacity: ${item.readAt ? '0.7' : '1'};
        background: ${item.readAt ? 'transparent' : 'var(--accent-soft, rgba(109,74,255,0.1))'};
      `;
      
      const timeStr = formatDate(item.firedAt || item.createdAt);
      
      el.innerHTML = `
        <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:4px;">
          <span style="font-weight:600; min-width:0; overflow-wrap:anywhere;">${escapeHtml(shownTitle(item))}</span>
          <span style="color:var(--text-dim); font-size:0.85em; flex:0 0 auto;">${timeStr}</span>
        </div>
        <div style="opacity:0.9; font-size:0.95em; overflow-wrap:anywhere; white-space:pre-line;">${escapeHtml(shownBody(item))}</div>
        ${!item.readAt ? `<div style="margin-top:8px; font-size:0.8em; color:var(--accent);">● ` +
          escapeHtml(window.t('notifs.unread')) + `</div>` : ''}
      `;
      
      if (newerElsewhere(item)) addUpdateNow(el);
      addItemActs(item, el);

      el.addEventListener('click', () => {
        // real per-app bridges (A7 router)
        const opened = openTarget(item);
        if (!item.readAt) {
          item.readAt = Date.now();
          noteChange();        // read state must travel
          saveSliceThrottled(200);
          renderPanelItems(container);
          updateBadge();
        }
        // A notice that opens a window or an app (the update notice
        // opens "What's new", Chris 2026-10-13) closes the panel: it
        // would otherwise stay on top of what just opened. A notice
        // with no target only marks itself read, the panel stays.
        if (opened) closeNotificationPanel();
      });
      
      return el;
  }

  // NOTIF-TASK K1 (Chris 2026-12-27, «συνέδεσε όλα τα apps με εργασίες»):
  // every notice, wherever it comes from, gets a ⋯ button with what can
  // be done with it: a To-Do task, a note, a Kanban card or a Calendar
  // event (each opens that app prefilled through Automations' own
  // bridges, AUTO-2: nothing is written until the person saves there),
  // «Send to Claude» (the text goes to the clipboard and Claude opens,
  // as everywhere else in orOS: never in an address), «Open the thread»
  // when the notice carries a claude.ai link, and «Always do this», which
  // opens Automations with a ready rule (a notice from this source → the
  // step picked), off until the person saves it. Locked apps' notices
  // and Passwords never get the menu (AUTO-4, APPLOCK-1).
  var ACT_STEPS = [
    { k: 'todo', app: 'todo', icon: '\u2611', fb: 'To-Do task' },
    { k: 'note', app: 'notes', icon: '\u270e', fb: 'Note' },
    { k: 'card', app: 'kanban', icon: '\u25a6', fb: 'Kanban card' },
    { k: 'event', app: 'calendar', icon: '\u25f7', fb: 'Calendar event' }
  ];
  var ACT_TASK = { k: 'task', app: 'todo', icon: '\u2713', fb: 'Task (where tasks go)' };
  var CLAUDE_LINK = /https:\/\/claude\.ai\/[A-Za-z0-9\-._~\/?#=&%]{1,400}/;
  function actText(item) {
    var ti = String(shownTitle(item) || '').trim(), bo = String(shownBody(item) || '').replace(/\s+/g, ' ').trim();
    return (bo && bo !== ti ? ti + (ti ? ': ' : '') + bo : ti).slice(0, 1500);
  }
  // The claude.ai thread a notice is about: its own url (K4) or the
  // first claude.ai link in its text. Only https://claude.ai/.
  function claudeLink(item) {
    if (!item) return '';
    if (typeof item.url === 'string' && /^https:\/\/claude\.ai\//.test(item.url) && item.url.length <= 400) return item.url;
    var m = CLAUDE_LINK.exec(String(item.title || '') + ' ' + String(item.body || ''));
    return m ? m[0].replace(/[).,;]+$/, '') : '';
  }
  function fromClaude(item) {
    if (!item) return false;
    if (claudeLink(item)) return true;
    return item.ns === 'programs' && /^claude\s*:/i.test(String(item.title || ''));
  }
  function actsAllowed(item) {
    return !!item && item.ns !== 'passwords' && !lockHidesNs(item.ns) && !(item.ns === 'system' && item.type === 'update');
  }
  function actApps() {
    var A = window.orosAutomations;
    try { return A && typeof A.installed === 'function' ? A.installed() : []; } catch (e) { return []; }
  }
  // The step for one kind; the notice's text comes in through {text}.
  function actStep(k, item) {
    var title = String(shownTitle(item) || '').slice(0, 120) || '{text}';
    if (k === 'todo') return { a: 'todo', items: ['{text}'] };
    if (k === 'note') return { a: 'note', title: title.replace(/[{}]/g, ''), text: '{text}' };
    if (k === 'card') return { a: 'card', title: '{text}' };
    if (k === 'task') return { a: 'task', text: '{text}' };          // K2: wherever tasks go
    return { a: 'event', title: '{text}', off: 0 };
  }
  function actRun(k, item) {
    var A = window.orosAutomations;
    if (!A || typeof A.runAction !== 'function') return false;
    var said = k === 'todo' || k === 'card' || k === 'event' ? actText(item).slice(0, 200) : actText(item);
    try { return !!A.runAction(actStep(k, item), Date.now(), said); } catch (e) { return false; }
  }
  // The rule «Always do this» proposes: notices from this source (a
  // program by its name, as the inbox groups it) → the step.
  function actRule(k, item) {
    var g = groupOf(item), when = { t: 'notice', app: item.ns || 'system' };
    if (item.ns === 'programs' && g.key.indexOf('prog:') === 0) when.word = g.label.slice(0, 60);
    var st = ACT_STEPS.concat([ACT_TASK]).filter(function (s) { return s.k === k; })[0];
    var step = actStep(k, item);
    if (k === 'note') step.title = g.label.slice(0, 60) + ' \u00b7 {date}';
    return { name: (g.label + ' \u2192 ' + tx('notifs.act.' + k, st ? st.fb : k)).slice(0, 80), when: when, 'do': [step] };
  }
  function actDone(item, container, opened) {
    if (!item.readAt) {
      item.readAt = Date.now();
      noteChange();
      saveSliceThrottled(200);
      updateBadge();
    }
    if (opened) closeNotificationPanel();
    else if (container) renderPanelItems(container, true);
  }
  function actBtn(label, cls, onClick) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'notif-act ' + cls;
    b.style.cssText = 'min-height:32px;padding:4px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface,transparent);color:var(--text);font:inherit;font-size:0.85em;cursor:pointer;max-width:100%;overflow-wrap:anywhere;';
    b.textContent = label;
    b.addEventListener('click', function (e) { e.stopPropagation(); onClick(b); });
    return b;
  }
  function addItemActs(item, el) {
    if (!actsAllowed(item)) return;
    var head = el.firstElementChild;
    if (!head) return;
    var more = document.createElement('button');
    more.type = 'button';
    more.className = 'notif-more';
    more.textContent = '\u22ef';
    more.title = tx('notifs.act.more', 'What to do with it');
    more.setAttribute('aria-label', more.title);
    more.setAttribute('aria-expanded', 'false');
    more.style.cssText = 'flex:0 0 auto;min-width:32px;min-height:32px;margin:-6px -8px -6px 0;background:none;border:0;color:var(--text-dim);font-size:1.2em;line-height:1;cursor:pointer;border-radius:6px;';
    head.appendChild(more);
    var row = null;
    more.addEventListener('click', function (e) {
      e.stopPropagation();
      if (row) { row.remove(); row = null; more.setAttribute('aria-expanded', 'false'); return; }
      row = actRow(item, el);
      el.appendChild(row);
      more.setAttribute('aria-expanded', 'true');
      var first = row.querySelector('button');
      if (first) first.focus();
    });
  }
  function actRow(item, el) {
    var row = document.createElement('div');
    row.className = 'notif-acts';
    row.setAttribute('role', 'group');
    row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;';
    row.addEventListener('click', function (e) { e.stopPropagation(); });
    var apps = actApps();
    var steps = ACT_STEPS.filter(function (s) { return apps.indexOf(s.app) >= 0; });
    steps.forEach(function (s) {
      row.appendChild(actBtn(s.icon + ' ' + tx('notifs.act.' + s.k, s.fb), 'act-' + s.k, function () {
        actDone(item, null, actRun(s.k, item));
      }));
    });
    var H = window.orosAiHelper;
    if (H && typeof H.claude === 'function') {
      row.appendChild(actBtn('\u2726 ' + tx('notifs.act.claude', 'Send to Claude'), 'act-claude', function () {
        var g = groupOf(item);
        var lead = tx('notifs.act.claudeLead', 'An orOS notice from {src}:').replace('{src}', g.label);
        var link = claudeLink(item);
        H.claude(lead + '\n\n' + actText(item) + (link && actText(item).indexOf(link) < 0 ? '\n' + link : ''));
        actDone(item, null, true);
      }));
    }
    var link = claudeLink(item);
    if (link) {
      row.appendChild(actBtn('\u2197 ' + tx('notifs.act.thread', 'Open the thread'), 'act-thread', function () {
        window.open(link, '_blank', 'noopener');
        actDone(item, null, true);
      }));
    } else if (item.ns === 'programs' && fromClaude(item) && typeof item.deepLink === 'string' && /^programs:act:/.test(item.deepLink)) {
      // K4: Claude desktop's own notice opens its thread there (NOTIF-ACT)
      row.appendChild(actBtn('\u2197 ' + tx('notifs.act.thread', 'Open the thread'), 'act-thread', function () {
        actDone(item, null, openTarget(item));
      }));
    }
    var A = window.orosAutomations;
    if (steps.length && apps.indexOf('automations') >= 0 && item.ns !== 'automations' && A && typeof window.__orosOpenAt === 'function') {
      row.appendChild(actBtn('\u21bb ' + tx('notifs.act.always', 'Always do this…'), 'act-always', function (b) {
        // the same row, now the steps the rule can take
        while (row.firstChild) row.removeChild(row.firstChild);
        var say = document.createElement('div');
        say.style.cssText = 'flex:1 0 100%;font-size:0.85em;color:var(--text-dim);';
        say.textContent = tx('notifs.act.alwaysAsk', 'For every notice from {src}:').replace('{src}', groupOf(item).label);
        row.appendChild(say);
        [ACT_TASK].concat(steps).forEach(function (s) {
          row.appendChild(actBtn(s.icon + ' ' + tx('notifs.act.' + s.k, s.fb), 'always-' + s.k, function () {
            window.__orosOpenAt('automations', { newRule: actRule(s.k, item) });
            actDone(item, null, true);
          }));
        });
        var f = row.querySelector('.always-task');
        if (f) f.focus();
      }));
    }
    if (!row.firstChild) {
      var none = document.createElement('div');
      none.style.cssText = 'font-size:0.85em;color:var(--text-dim);';
      none.textContent = tx('notifs.act.none', 'Nothing to do with this one here.');
      row.appendChild(none);
    }
    return row;
  }

  function formatDate(ts) {
    const d = new Date(ts);
    const now = new Date();
    const diffMs = now - d;
    const diffMin = Math.floor(diffMs / 60000);
    const diffHour = Math.floor(diffMs / 3600000);
    const diffDay = Math.floor(diffMs / 86400000);
    var loc = window.orosLang === 'el' ? 'el-GR' : 'en-GB';
    
    if (diffMin < 1) return window.t('notifs.justnow');
    if (diffMin < 60) return window.t('notifs.minago').replace('{n}', String(diffMin));
    if (diffHour < 24) return window.t('notifs.hourago').replace('{n}', String(diffHour));
    if (diffDay < 7) return window.t('notifs.dayago').replace('{n}', String(diffDay));
    
    return d.toLocaleDateString(loc, { day: '2-digit', month: 'short' });
  }
  
    // ===== SYNC SLICE — REAL MERGE (NT-1) =====
  // What was wrong: the slice was registered with THREE arguments —
  // no merge function. The "merge" lived inside the setter, but the
  // engine never called the setter: for a mergeless slice whose
  // local copy differs from its baseline, sync.js parks the remote
  // and pushes local. And local ALWAYS differed, because the getter
  // returned the live object, device-local meta included, and
  // meta.lastSweep moves every minute. Result: every sync cycle on
  // every device uploaded the whole blob with nothing changed, and
  // inboxes / read states / settings never converged between devices.
  // Now: the getter returns a CANONICAL copy without meta, and the
  // union is a pure, symmetric merge function the engine can call.

  function sortKeys(v) {
    if (Array.isArray(v)) return v.map(sortKeys);
    if (v && typeof v === 'object') {
      var o = {};
      Object.keys(v).sort().forEach(function (k) { o[k] = sortKeys(v[k]); });
      return o;
    }
    return v;
  }

  // An item leaves the inbox AT its expiresAt (emit stamps
  // now + ttlDays, default 7). Owner decision 2026-10-06: the old
  // rule added 7 more days on top, so "7 days" was really 14.
  // The sweep and the merge share this one rule.
  function itemGone(item, now) {
    return !!(item && typeof item.expiresAt === 'number' && item.expiresAt <= now);
  }

  function numOrNull(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }

  // NOTIF-TASK K4: a notice may carry the claude.ai thread it is about
  // (webhooks and routines from Claude). Only https://claude.ai/, ≤ 400;
  // anything else is dropped. Items without one keep their old shape
  // (no key), so the slice of every device stays byte for byte the same.
  var ITEM_URL_RE = /^https:\/\/claude\.ai\/[A-Za-z0-9\-._~\/?#=&%]{0,390}$/;
  function itemUrl(v) { return typeof v === 'string' && ITEM_URL_RE.test(v) ? v : ''; }
  function withUrl(out, v) { var u = itemUrl(v); if (u) out.url = u; return out; }
  function itemCanon(it) {
    if (!it || typeof it !== 'object' || typeof it.id !== 'string' || !it.id) return null;
    return withUrl({
      id: it.id,
      dedupKey: (typeof it.dedupKey === 'string' && it.dedupKey) ? it.dedupKey : null,
      ns: (typeof it.ns === 'string') ? it.ns : '',
      type: (typeof it.type === 'string') ? it.type : 'reminder',
      title: (typeof it.title === 'string') ? it.title : '',
      body: (typeof it.body === 'string') ? it.body : '',
      deepLink: (typeof it.deepLink === 'string') ? it.deepLink : null,
      createdAt: numOrNull(it.createdAt) || 0,
      firedAt: numOrNull(it.firedAt),
      readAt: numOrNull(it.readAt),
      expiresAt: numOrNull(it.expiresAt)
    }, it.url);
  }

  function maxOrNull(a, b) {
    if (a === null) return b;
    if (b === null) return a;
    return Math.max(a, b);
  }

  // Deterministic order between two copies of ONE logical item: the
  // earlier one is the original; then the smaller id; then (same id,
  // different text — should not exist) the greater JSON.
  function itemFirst(a, b) {
    if (a.createdAt !== b.createdAt) return (a.createdAt < b.createdAt) ? a : b;
    if (a.id !== b.id) return (a.id < b.id) ? a : b;
    return (JSON.stringify(a) >= JSON.stringify(b)) ? a : b;
  }

  // Two copies of one logical item → one. "Read" and "fired" can
  // never be undone by a stale replica (latest stamp wins).
  function itemJoin(a, b) {
    var base = itemFirst(a, b);
    return withUrl({
      id: base.id, dedupKey: base.dedupKey, ns: base.ns, type: base.type,
      title: base.title, body: base.body, deepLink: base.deepLink,
      createdAt: base.createdAt,
      firedAt: maxOrNull(a.firedAt, b.firedAt),
      readAt: maxOrNull(a.readAt, b.readAt),
      expiresAt: base.expiresAt
    }, base.url);
  }

  // Canonical slice — ONE builder for the getter, the merge and the
  // setter. Items: valid, not gone, ONE per logical notification —
  // identity = the dedupKey (both devices' engines emit the same
  // reminder under the same key with different ids), or the id for
  // an item without a key. Newest first, capped at 300.
  // Settings / toggles with sorted keys.
  function notifBuild(settings, toggles, rawItems, now) {
    var byKey = {};
    for (var i = 0; i < rawItems.length; i++) {
      var c = itemCanon(rawItems[i]);
      if (!c || itemGone(c, now)) continue;
      var k = c.dedupKey ? ('k:' + c.dedupKey) : ('i:' + c.id);
      byKey[k] = byKey[k] ? itemJoin(byKey[k], c) : c;
    }
    var items = Object.keys(byKey).map(function (k) { return byKey[k]; });
    items.sort(function (a, b) {
      if (a.createdAt !== b.createdAt) return b.createdAt - a.createdAt;
      return (a.id < b.id) ? -1 : (a.id > b.id) ? 1 : 0;
    });
    if (items.length > 300) items = items.slice(0, 300);
    return {
      ver: 1,
      settings: sortKeys(settings),
      appToggles: sortKeys(toggles),
      items: items
    };
  }

  function notifSide(x) {
    x = (x && typeof x === 'object') ? x : {};
    var settings = (x.settings && typeof x.settings === 'object') ? x.settings : defaultSettings();
    return {
      settings: settings,
      rev: (typeof settings.settingsRev === 'number' && isFinite(settings.settingsRev)) ? settings.settingsRev : 0,
      toggles: (x.appToggles && typeof x.appToggles === 'object') ? x.appToggles : {},
      items: Array.isArray(x.items) ? x.items : []
    };
  }

  // Getter: PURE (new objects, no writes) and canonical. meta is
  // device-local and never leaves this device.
  function notifSliceGet() {
    var s = notifSide(state.slice);
    return notifBuild(s.settings, s.toggles, s.items, Date.now());
  }

  // mergeFn(local, remote) — symmetric and deterministic.
  // Settings + toggles travel together: higher settingsRev wins the
  // pair; on an exact tie the greater JSON (the same on both devices).
  function notifMerge(a, b) {
    var A = notifSide(a), B = notifSide(b);
    var w;
    if (A.rev !== B.rev) w = (A.rev > B.rev) ? A : B;
    else {
      var ja = JSON.stringify([sortKeys(A.settings), sortKeys(A.toggles)]);
      var jb = JSON.stringify([sortKeys(B.settings), sortKeys(B.toggles)]);
      w = (ja >= jb) ? A : B;
    }
    // FOCUS-1: the focus modes ride inside the settings but merge on
    // their own stamps (a sound changed on one device never undoes a
    // mode started on another). Left out until someone used them.
    var settings = w.settings, F = focusApi();
    if (F && (F.touched(A.settings.focus) || F.touched(B.settings.focus))) {
      settings = {};
      Object.keys(w.settings).forEach(function (k) { settings[k] = w.settings[k]; });
      settings.focus = F.merge(A.settings.focus, B.settings.focus);
    }
    return notifBuild(settings, w.toggles, A.items.concat(B.items), Date.now());
  }

  // Setter: pull-fed. Receives the MERGED slice from the engine (or
  // a raw remote in the degraded paths) and adopts it. NO markDirty
  // inside (anti-loop contract).
  function notifSliceSet(remote) {
    if (!remote || typeof remote !== 'object' ||
        !Array.isArray(remote.items)) return;

    var side = notifSide(remote);
    var built = notifBuild(side.settings, side.toggles, side.items, Date.now());
    state.slice = {
      ver: 1,
      settings: built.settings,
      appToggles: built.appToggles,
      items: built.items,
      meta: (state.slice && state.slice.meta) ? state.slice.meta : { lastSweep: 0 }   // device-local
    };
    // Pull-fed: save + repaint, deliberately NO noteChange().
    saveSliceNow();
    updateBadge();
    applyStackPosition();   // a position chosen on another device applies now, not at the next boot
    try { var Fp = focusApi(); if (Fp) Fp.changed(); } catch (e) {}   // a mode started on another device
    // Σ2-N3: items that fired on ANOTHER device while this tab was
    // closed get their toast NOW — same rules as bootSweep: fresh
    // (<24h), enabled, app-toggled, not quiet. Too-late items go
    // badge-only exactly like the boot path. firedAt stamping follows
    // the bootSweep contract (in-place, throttled save, NO noteChange
    // — the Math.max LWW above converges firedAt across devices).
    if (state.ready && getSetting('enabled', true)) {
      var cuNow = Date.now(), cuQuiet = 0;
      var cuFresh = state.slice.items.filter(function (it) {
        if (it.firedAt) return false;
        if (!getAppToggle(it.ns)) return false;
        if (quietFor(it.ns, cuNow)) { it.firedAt = cuNow; cuQuiet++; return false; }   // F4: never later
        if (cuNow - (it.createdAt || 0) > 24 * 60 * 60 * 1000) {
          it.firedAt = it.createdAt;   // too late — badge only
          return false;
        }
        return true;
      });
      cuFresh.forEach(function (it) {
        fireToast(it, false);
        it.firedAt = cuNow;
      });
      if (cuFresh.length || cuQuiet) saveSliceThrottled(500);
    }
  }
  
    // ===== EMIT — the shell-side bridge (Wave 1B) =====
  // The ONE entry point for shell-owned detectors (calendar engine,
  // cycle predictor, mood daily check, …). Everything flows through
  // here: inbox item + badge + toast, respecting enabled/appToggles/
  // quiet hours. Dedup is inbox-level (dedupKey) — a key fires once,
  // ever, until TTL prunes it or the caller uses a fresh key.
  // Returns the item id, or null when suppressed (disabled/quiet/
  // dedup/invalid) — suppression is a USER DECISION, not a failure.
  function emitCandidate(cand) {
    if (!state.ready) return null;
    if (!cand || typeof cand !== 'object' ||
        typeof cand.ns !== 'string' || !cand.ns ||
        typeof cand.title !== 'string' || !cand.title) return null;
    if (!getSetting('enabled', true)) return null;
    if (!getAppToggle(cand.ns)) return null;

    var now = Date.now();
    // Caller-supplied stable key (preferred: "cal:ev_x:2026-09-20")
    // or a synthesized one-per-day fallback.
    var dedupKey = (typeof cand.key === 'string' && cand.key)
      ? cand.ns + ':' + cand.key
      : cand.ns + ':' + (cand.type || 'reminder') + ':' +
        Math.floor(now / 86400000);

    for (var i = 0; i < state.slice.items.length; i++) {
      if (state.slice.items[i].dedupKey === dedupKey) return null;
    }

    var item = {
      id: 'nt_' + now.toString(36) + Math.random().toString(36).slice(2, 7),
      dedupKey: dedupKey,
      ns: cand.ns,
      type: cand.type || 'reminder',
      title: cand.title,
      body: (typeof cand.body === 'string') ? cand.body : '',
      deepLink: (typeof cand.deepLink === 'string') ? cand.deepLink : null,
      createdAt: now,
      firedAt: null,
      readAt: null,
      // Wave 6 — default 7-day TTL: the inbox is history, not an
      // archive (pruneExpiredItems doctrine finally applies to the
      // LOCAL path too, not just remote merges).
      expiresAt: cand.ttlDays ? now + cand.ttlDays * 86400000
                              : now + 7 * 86400000
    };
    withUrl(item, cand.url);           // K4: the claude.ai thread, when it has one
    state.slice.items.unshift(item);
    // Wave 6 — local hard cap (parity with notifSliceSet's 300):
    // engine emissions must never balloon the slice beyond the
    // merge cap. Items are newest-first → pop drops the OLDEST.
    while (state.slice.items.length > 300) state.slice.items.pop();
    noteChange();          // new inbox item = data → travels
    saveSliceThrottled(500);

    // Quiet hours = inbox + badge ONLY, no toast (silent capture —
    // the bell never misses anything, sleep is respected).
    // FOCUS-1 F4: a notice kept quiet is stamped as handled, so it never
    // pops up later (a mode ending, a reload); the summaries count it.
    if (!quietFor(item.ns, now)) fireToast(item, false);
    else item.firedAt = now;
    updateBadge();
    // Automations wave A2 (BR-EV): a rule may follow this notice. Only
    // notices posted on THIS device; never the rules' own (no loops)
    // and never Passwords (AUTO-4, also checked by the host).
    if (item.ns !== 'automations' && item.ns !== 'passwords') {
      setTimeout(function () {
        try {
          var A = window.orosAutomations;
          if (A && typeof A.notice === 'function') A.notice(item.ns, item.dedupKey, lockHidesNs(item.ns, true) ? lockNotice() : item.title + ' ' + item.body);   // APPLOCK-1: rules never read a locked app's text
        } catch (e) {}
      }, 0);
    }
    return item.id;
  }
  
  // Wave 6 — TRANSIENT toast: no inbox, no badge, no dedup, no
  // quiet-hours gate. Purpose: immediate feedback for an action the
  // user JUST took ("Working…", "Checking…") — it is the answer to
  // their own click, so it is never history and never sleeps.
  // Toggles are bypassed by design (same class as the menu closing);
  // style/position/sound/duration settings DO apply.
  function transientToast(cand) {
    if (!state.ready) return null;
    if (!cand || typeof cand !== 'object' ||
        typeof cand.title !== 'string' || !cand.title) return null;
    // Action support (undo pattern): validated ONCE here — fireToast
    // only checks presence. Transient items never enter slice.items,
    // so a function reference in the payload is NEVER serialized
    // or synced (same-origin iframe closure, safe by construction).
    var act = null;
    if (cand.action && typeof cand.action === 'object' &&
        typeof cand.action.label === 'string' && cand.action.label &&
        typeof cand.action.fn === 'function') {
      act = { label: cand.action.label, fn: cand.action.fn };
    }
    var item = {
      id: 'tmp_' + Date.now().toString(36),
      dedupKey: 'transient',
      ns: (typeof cand.ns === 'string') ? cand.ns : 'system',
      type: 'transient',
      title: cand.title,
      body: (typeof cand.body === 'string') ? cand.body : '',
      deepLink: (typeof cand.deepLink === 'string') ? cand.deepLink : null,
      action: act,
      createdAt: Date.now(),
      firedAt: Date.now(),   // pre-fired: never eligible for catch-up
      readAt: Date.now(),    // pre-read: can never drive the badge
      expiresAt: null
    };
    fireToast(item, false);
    return item.id;
  }
  
    // ===== PUBLIC API (exposed to apps) =====
  
  window.orosNotifs = {
    VERSION,
    
    // Settings
    getSetting,
    setSetting,
    getAppToggle,
    setAppToggle,
    
    // Wave 6 — the shell's toggle UI renders from THIS list
    // (single source of truth, no mirrored arrays)
    getKnownApps: () => KNOWN_APPS.slice(),
    // APPLOCK-1 W4: how many notices are unread (the lock screen shows
    // the number only, when its owner switched that on).
    unread: () => (state.slice && Array.isArray(state.slice.items) ? state.slice.items.filter(i => !i.readAt).length : 0),
 
    // Manual operations
    fireToast,
    markAsRead,
    // ASK-NOTE: the notices whose key starts with ns:prefix (id, key and
    // read time only), so a caller can mark its own older ones read.
    keyed: function (ns, prefix) {
      var k = String(ns || '') + ':' + String(prefix || '');
      var items = state.slice && Array.isArray(state.slice.items) ? state.slice.items : [];
      return items.filter(function (i) { return typeof i.dedupKey === 'string' && i.dedupKey.indexOf(k) === 0; })
        .map(function (i) { return { id: i.id, dedupKey: i.dedupKey, readAt: i.readAt || null }; });
    },
    emit: emitCandidate,
    transient: transientToast,
    // Opens a deep link ("todo:<list>") as a click on its item would.
    openLink: function (dl) { return openTarget({ deepLink: String(dl || '') }); },
    openNotificationPanel,
    closeNotificationPanel,
    // BR-TODAY-90: the inbox's groups (NOTIF-GRP), names and counts only,
    // for the Dashboard card; never a notice's title or text.
    groups: function () {
      var items = state.slice && Array.isArray(state.slice.items) ? state.slice.items : [];
      return panelGroups(items).map(function (g) {
        return { key: g.key, label: g.label, n: g.items.length, unread: g.unread, last: g.items.length ? g.items[0].createdAt : 0 };
      });
    },
    // BR-TODAY-90: open the inbox showing one group ('' = all of them).
    openPanel: function (src) {
      panelView.src = typeof src === 'string' ? src.slice(0, 90) : '';
      var p = document.getElementById('oros-notif-panel');
      var c = p ? p.querySelector('.notif-items') : null;
      if (c) { renderPanelItems(c); return; }
      openNotificationPanel();
    },
    updateBadge,
    // Do Not Disturb (Quick settings): { on, until } (until 0 = until off)
    dnd: () => getDnd(Date.now()),
    setDnd,
    // FOCUS-1: is a pop-up or sound of this app kept silent right now?
    silent: (ns) => quietFor(String(ns || ''), Date.now()),
    setFocus,
    // focus.js calls this once it has loaded (late bundle).
    focusReady: function () {
      if (!state.ready) return;
      migrateDnd();
      try { var F = focusApi(); if (F) F.changed(); } catch (e) {}
    },
    
    // NOTIF-OS: the computer's notifications (Settings shows its switches)
    desk: () => ({ ok: desk.ok, origin: deskOrigin(), phone: !BG.n && !!bgPhone() }),
    bgState: bgState,
    bgSet: bgSet,
    osText: (item) => osText(item),

    // Direct access (for debugging)
    getState: () => state,
    getSlice: () => state.slice
  };

  // NOTIF-USB: one notice from a program on orOS USB.
  function onDeskNotify(e) {
    var n = null;
    try { n = JSON.parse(String((e && e.detail) || '')); } catch (x) { return; }
    if (!n || typeof n !== 'object') return;
    var app = String(n.app || '').trim().slice(0, 80);
    var summary = String(n.summary || '').trim().slice(0, 200);
    var body = String(n.body || '').trim().slice(0, 1000);
    var key = String(n.key || '').slice(0, 120);
    if (!summary) summary = app;
    if (!summary || !key) return;
    // NOTIF-ACT: a notice the program lets open (its default action).
    var act = typeof n.act === 'string' && DESK_ACT_RE.test(n.act) ? n.act : '';
    if (act) deskActKeep(act);
    emitCandidate({
      ns: 'programs', type: 'program', key: key,
      title: app && app !== summary ? app + ': ' + summary : summary,
      body: body, ttlDays: 2,
      deepLink: act ? 'programs:act:' + act : undefined
    });
  }

  // ===== INITIALIZATION =====

  function init() {
    // Wait for the sync engine (shell loads sync.js first; verified
    // contract: window.orosSync.registerSlice(name, getFn, setFn))
    if (!window.orosSync || typeof window.orosSync.registerSlice !== 'function') {
      setTimeout(init, 100);
      return;
    }

    // Load slice from localStorage
    loadSlice();

    // Register sync slice — engine encrypts the payload in transit
    // (AES-GCM inside sync.js), the local cache is plaintext
    // same-trust-zone as every other slice.
    // NT-1: no storage key (this module is always live, a closed-app
    // proxy is never needed) — and the merge function as 5th argument.
    window.orosSync.registerSlice('notifs', notifSliceGet, notifSliceSet, null, notifMerge);

    // NOTIF-USB: programs on orOS USB (Flatpak programs such as Steam or
    // Proton Mail Bridge) post the computer's desktop notifications; the
    // USB's System extension hands them here (oros-usb system/notify.go)
    // as a JSON string. Plain text only, inbox + toast like any app, its
    // own switch ("programs"); the attribute tells the extension someone
    // listens (it shows its own pop-up otherwise).
    document.addEventListener('oros-desk-notify', onDeskNotify);
    try { document.documentElement.setAttribute('data-oros-desk-notify', '1'); } catch (e) {}

    // Build GNOME-style toast stack container (top-right, below taskbar)
    ensureToastStack();
    applyStackPosition();

    // Visibility change hook (mobile catch-up)
    document.addEventListener('visibilitychange', onVisibilityChange);

    // Taskbar bell
    ensureTaskbarBell();

    // Boot sweep
    state.ready = true;
    migrateDnd();
    bootSweep();
    deskCheck();   // NOTIF-OS: the tray of orOS on the computer
    bgStart();

    // NO setInterval(60000) — shell doctrine: "no idle timers".
    // The 60s sweep piggybacks the shell's 1s clock tick via
    // notifTickThrottled() (added in renderClock by the shell patch).
    // Until that patch is applied, the visibility hook alone keeps
    // sweeps alive (boot + every tab-visible).
    log(`Module v${VERSION} initialized`);
  }

  // Exposed for the shell's renderClock piggyback (calRemTick
  // precedent): called every 1s, self-throttles to 60s. Cheap:
  // timestamp compare only, the heavy scan sits behind the gate.
  window.orosNotifs.tick = function () {
    var now = Date.now();
    if (now - (state._lastTick || 0) < 60000) return;
    state._lastTick = now;
    scheduledSweep();
    deskCheck();   // NOTIF-OS: the tray may have started or quit
    try { var F = focusApi(); if (F) F.changed(); } catch (e) {}   // a schedule or an "until" ran out
  };

  // ===== STACK CONTAINER CREATION =====
  // Reposition the LIVE stack container from the persisted
  // setting. Runs on boot, on every position change and after
  // lazy stack creation — the container is never rebuilt, only
  // moved (open toasts keep their DOM/observers intact).
  function applyStackPosition() {
    if (!toastStack) return;
    var pos = getPositionStyles(getSetting('position', 'bottom-right'));   // default = defaultSettings()
    // Wipe ALL placement keys first — switching from e.g.
    // 'bottom-left' back to 'top-right' must clear the old
    // bottom/left, not layer the new top/right over them.
    toastStack.style.top = '';
    toastStack.style.bottom = '';
    toastStack.style.left = '';
    toastStack.style.right = '';
    toastStack.style.transform = '';
    var k;
    for (k in pos) {
      if (Object.prototype.hasOwnProperty.call(pos, k) && pos[k]) {
        toastStack.style[k] = pos[k];
      }
    }
    // Vertical alignment: toasts stack downward from the top edge,
    // upward from the bottom edge (GNOME shell convention).
    toastStack.style.justifyContent = '';
    if (pos.bottom) toastStack.style.flexDirection = 'column-reverse';
    else toastStack.style.flexDirection = 'column';
  }

  function ensureToastStack() {
    if (toastStack) return toastStack;
    
    toastStack = document.createElement('div');
    toastStack.id = 'oros-toast-stack';
    Object.assign(toastStack.style, {
      position: 'fixed',
      top: 'calc(58px + env(safe-area-inset-top,0px))',
      right: '20px',
      zIndex: 10000,   // ladder: toasts above splash (9999) — Σ1 β1
      width: '400px',
      maxWidth: '90vw',
      display: 'flex',
      flexDirection: 'column',
      gap: '8px',
      pointerEvents: 'none',   // clicks pass through to underlying UI
      maxHeight: 'calc(100vh - 120px)',
      overflow: 'visible'
    });
    document.body.appendChild(toastStack);
    return toastStack;
  }

  function ensureTaskbarBell() {
    // Check if bell already exists
    if (document.getElementById('oros-taskbar-bell')) {
      updateBadge();
      return;
    }
    
    // VERIFIED shell reality (index.html): the taskbar tray is
    // ".bar-right" — static buttons are #btn-lang, #bar-time,
    // #bar-date. There is NO #oros-taskbar and NO #oros-clock.
    var bar = document.querySelector('.bar-right');
    if (!bar) {
      if (state._bellRetryTimer) clearTimeout(state._bellRetryTimer);
      state._bellRetryTimer = setTimeout(ensureTaskbarBell, 100);
      return;
    }
    
    // Inline SVG bell (orOS doctrine: no emoji icons, no icon fonts)
    var BELL_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>';
    
    var bellBtn = document.createElement('button');
    bellBtn.id = 'oros-taskbar-bell';
    bellBtn.type = 'button';
    bellBtn.innerHTML = BELL_SVG;
    bellBtn.setAttribute('aria-label', window.t('notifs.title'));
    bellBtn.style.cssText =
      'background:none;border:none;color:var(--text);cursor:pointer;' +
      'position:relative;display:flex;align-items:center;justify-content:center;' +
      'width:44px;height:44px;flex-shrink:0;';   // NOT-R1: Part VIII touch target
    
    bellBtn.addEventListener('click', function (e) {
      e.stopPropagation();   // never falls through to the outside-close handler
      // ...so close the orOS menu here: one tray popup at a time.
      const menu = document.getElementById('app-menu');
      if (menu) menu.classList.remove('open');
      openNotificationPanel();
    });
    
    // Insert before #btn-lang (JS-injected widgets like the sync dot
    // sit even earlier — final order: sync-dot, wx-chip, bell, lang, time, date)
    var lang = document.getElementById('btn-lang');
    if (lang && lang.parentNode === bar) {
      bar.insertBefore(bellBtn, lang);
    } else {
      bar.appendChild(bellBtn);
    }
    
    updateBadge();
  }

  // Kickoff initialization when DOM is ready
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Clean shutdown on page unload — saveSliceThrottled(0) was a
  // setTimeout(0) that never ran before the page died. Flush NOW.
  window.addEventListener('beforeunload', () => {
    saveSliceNow();
  });
})();