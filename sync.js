// ============================================================
// orOS Core v0.9.2 — Dropbox Sync module (Zero-Knowledge Sync v0.9)
// 2026-10-17 (A43): a cloud backup can be restored from Settings ›
//   Sync. A restore is a rollback for every device: rescue copy here,
//   the current blob kept as a backup, conditional upload with a
//   higher meta.restoreEpoch; a device that pulls a newer epoch keeps
//   a rescue copy and takes the cloud whole (see restoreBackup).
// 2026-10-07 (A70): the blob and the vault key wraps are sealed with
//   PBKDF2 600,000 rounds (was 100,000) and say so in a new "iter"
//   field. A blob without "iter" is read at 100,000, so every old
//   blob and cloud backup stays readable. A device on an older bundle
//   cannot read a 600,000 blob — and cannot overwrite it either (the
//   push guard refuses a cloud it cannot decrypt) until it updates.
//   Derived keys are cached per (passphrase, salt, rounds), and one
//   salt is reused for a passphrase's writes in a session (fresh IV
//   every time), so only the first push/pull pays the derivation.
// 2026-10-07 (core audit):
//   SY-Q1 — a FULL localStorage (R30) no longer breaks the engine or
//     its callers. markDirty() never throws (it used to throw into
//     every caller: a language toggle failed, an alarm never rang);
//     the dirty state is kept in memory when it cannot be stored. A
//     token refresh keeps the new token in memory. A mailbox copy or
//     deferral flag that cannot be saved stops the next upload
//     ("storage-full", nothing is overwritten in the cloud); a
//     baseline that cannot be saved is kept in memory.
// 2026-10-06 (audit; the version line above is unchanged on purpose):
//   SY-D1 — every upload is CONDITIONAL on the cloud revision this
//     device last pulled and applied (Dropbox mode "update"/"add" +
//     strict_conflict). A refused write → pull, merge, retry. No
//     device can replace a blob it has not seen any more.
//   SY-D2 — cloud backup copies: one per device per day, newest 7.
//   SY-D4 — storage adapter: conditional writes are the provider's own
//     ("add" / "update"), no read-compare-write window.
//   VD-KEY — changePassphrase re-wraps /vault/key.json (two steps
//     around the blob), so the Vault survives a passphrase change.
//   SY-D6 — a merge function that throws no longer means "take the
//     remote copy": local stays, the cloud copy is relayed.
//   SY-D5 — a live registration made from the app frame ends when
//     that frame shows another document: the slice returns to its
//     stored (proxy) form.
//   SY-D3 — a true conflict on a CLOSED app that can merge when open
//     is deferred: local stays, the cloud copy is relayed untouched,
//     the app's own merge joins both at its next open.
//   SY-1 — factory reset also deletes /vault. SY-2 — a failed
//     adapter upload rejects.
// v0.9.2 — applyPayload unknown-slice carry: FRESH read-modify-write
//   (parkRemote may have written the mailbox earlier in the SAME
//   loop — a pre-loop snapshot would clobber that park, destroying
//   another device's only surviving copy of its work).
// v0.9.1 — CRITICAL: contentDownload no longer throws on 409
//   (empty cloud). The eager !res.ok throw made every caller's
//   status===409 branch unreachable: push-on-empty-cloud failed,
//   pull-on-empty-cloud surfaced a generic error instead of the
//   honest "cloud is empty" toast, and changePassphrase broke on
//   a fresh reset. Status errors also pass through unwrapped so
//   errorKey() maps auth failures correctly.
//
// v0.8.1 — divergence-guard hardening: a MISSING baseline counts
//   as DIVERGED (not clean) for mergeless slices (baselineExists
//   discriminator in applySlice).
//
// - window.orosSync — shared sync framework for the shell + all apps
// - Dropbox PKCE OAuth (app-folder scoped, no client secret)
// - AES-GCM + PBKDF2 client-side encryption (zero-knowledge)
// - Trusted device vault: passphrase sealed with a NON-EXTRACTABLE
//   AES key living in IndexedDB (opt-in per device).
// - Dirty flag: any slice change marks sync pending (persisted).
// - Auto engine: boot reconcile (pull, then push if dirty),
//   periodic push (default 3 min) when dirty, push on tab hide,
//   reconcile on tab-visible AND on "online" (v0.8).
//
// v0.6 — PERSISTED SLICE REGISTRY + CARRY-FORWARD:
//   - registerSlice(name, get, set, storageKey?) persists the
//     storageKey → future boots hydrate lightweight proxies
//     (get/set read/write the app's localStorage directly), so
//     pushes/pulls carry app slices EVEN WHEN THE APP IS CLOSED.
//   - Unknown remote slices (app never registered anywhere on this
//     device) are held in a carry mailbox and pushed forward —
//     a device can never silently wipe app data it doesn't know.
//
// v0.7 — SLICE MERGE API + FULL RECONCILE:
//   - registerSlice(..., mergeFn?) — opt-in 5th argument. Apps
//     with multi-entity data (To-Do, Kanban) supply mergeFn so
//     concurrent edits on two open devices CONVERGE instead of
//     last-write-wins wiping one side.
//   - mergeFn(local, remote) → merged state. Must be deterministic:
//     both devices, given the same two inputs, must produce the
//     same output (tie-breaks: bigger mtime wins, then lexicographic).
//   - Engine flow per slice on pull:
//       merged = merge(local, remote)
//       if merged ≠ local → set(merged) + re-render (count++)
//       if merged ≠ remote → cloud is stale → markDirty → next
//       push uploads the converged state.
//     Equality via JSON.stringify — payloads are plain JSON.
//   - CONTRACT: setter may receive (data, info) where
//     info.merged === true means the value came from a merge, not
//     a wholesale remote overwrite (apps use it for a toast).
//     Legacy setters ignore the second argument — safe.
//
// v0.8 — DIVERGENCE GUARD (offline / closed-app data loss):
//   - ROOT CAUSE FIXED (reported live): an offline edit made while
//     an app was CLOSED was destroyed by the first online pull —
//     the hydrated proxy (mergeless) applied the remote blob
//     WHOLESALE over localStorage, and the follow-up push uploaded
//     the wipe. Unpushed local work was destroyable.
//   - Per-slice baselines ("oros-sync-baselines"): content hash of
//     each slice as last KNOWN-SYNCED (recorded on every successful
//     push and on every clean apply).
//   - applySlice guard: a MERGELESS slice (closed-app proxy, or an
//     app without mergeFn) whose local content DIVERGES from its
//     baseline carries unpushed local work → remote is NEVER
//     applied over it. Instead the remote parks in the carry
//     mailbox, local is flagged dirty (cloudStale) and the next
//     push uploads the local work as the new truth.
//   - Parked remotes survive until the app opens LIVE and
//     registers WITH a merge function — registerSlice's flush
//     merges them into local, so both sides' work converges
//     (a carried snapshot can never clobber newer local work).
//     Mergeless live slices apply parked data only when local
//     storage is empty (restore case); otherwise the parked
//     snapshot is by construction older than this device's last
//     successful push and is dropped.
//   - collectPayload no longer DROPS carry entries for known
//     slices — they are divergence lifelines, not relics.
//   - "online" event: the engine reconciles the moment
//     connectivity returns (was: interval / tab-visible only).
//   - BOOTSTRAP: a missing baseline (first run after upgrade)
//     counts as CLEAN — pre-v0.8 devices were LWW-synced already,
//     so their first guarded pull behaves exactly like before.
//   - ACCEPTED LIMIT: two devices offline-editing the same CLOSED
//     app converge only when one of them opens it live somewhere
//     (merge needs app code). Nothing unpushed is ever destroyed;
//     the losing side's work re-emerges through the parked
//     snapshot on the next live merge.
// ============================================================
(function () {
  "use strict";

  // ---------- Configuration ----------
  var DROPBOX_APP_KEY = "wnohlxz79ie8w3e";
  var BLOB_PATH       = "/orOS-data.json";
  var BACKUP_PREFIX   = "/orOS-backup-";
  var MAX_BACKUPS     = 7;                    // SY-D2
  var BACKUP_EVERY_MS = 24 * 60 * 60 * 1000;  // SY-D2: one cloud backup per device per day
  var BACKUP_STAMP_KEY = "oros-sync-last-backup";   // device-local: ms of this device's last backup copy
  var MAX_PUSH_RETRIES = 3;                   // SY-D1: pull-merge-retry rounds after a conflict
  var BLOB_VERSION    = 1;
  var PBKDF2_ROUNDS   = 600000;               // A70: new writes
  var PBKDF2_LEGACY   = 100000;               // blobs without "iter", raw vault envelopes
  var PBKDF2_MAX      = 5000000;              // a larger "iter" is refused (a crafted blob must not hang the tab)
  var INTERVAL_KEY = "oros-sync-interval";   // minutes; 0 = off
  var DIRTY_KEY       = "oros-sync-dirty";
  var VAULT_KEY       = "oros-vault-data";   // localStorage: sealed passphrase
  var SLICES_KEY      = "oros-slices";       // persisted registry: name -> storageKey
  var CARRY_KEY       = "oros-remote-carry"; // mailbox: name -> data (unknown + parked-remote slices)
  var MERGE_REG_KEY   = "oros-slices-merge"; // SY-D3: name -> 1 for apps whose LIVE registration brought a mergeFn
  var IMPORT_KEY      = "oros-import-carry"; // SY-IMP: name -> [imported data] waiting for the app's own merge
  var DEFER_KEY       = "oros-sync-deferred"; // SY-D3: name -> 1 while a closed app's conflict waits for its live merge

  // SY-R (FILES-V): slices that no longer travel in the blob.
  // "files-disk" was the whole Files disk as ONE snapshot; the disk
  // now syncs per file through Vault Drive (vault.js). A retired
  // name is never registered, never applied, never carried in the
  // mailbox and never uploaded — so the old snapshot leaves the cloud
  // blob with the next push. Manual backups still contain the disk:
  // the shell adds it on export and reads it on import.
  var RETIRED_SLICES = { "files-disk": true };
  var BASELINES_KEY   = "oros-sync-baselines"; // v0.8: name -> hash(last synced content)
  var SIZES_KEY       = "oros-sync-sizes";     // SY-HOLD: name -> characters of the last synced content
  var HELD_KEY        = "oros-sync-held";      // SY-HOLD: name -> { why, at, was, now } while held
  var RESCUE_SEEN_KEY = "oros-sync-rescue-seen"; // SY-HOLD: name -> hash of the app's "<key>-broken" copy already seen
  var HOLD_MIN_CHARS  = 4096;                  // SY-HOLD: smaller synced content is never judged as "fell back"
  var DEBOUNCE_MS     = 5000;                // v0.7.1: quiet period after last edit

  var TOKEN_API   = "https://api.dropboxapi.com/oauth2/token";
  var AUTH_URL    = "https://www.dropbox.com/oauth2/authorize";
  var RPC_API     = "https://api.dropboxapi.com/2/";
  var CONTENT_API = "https://content.dropboxapi.com/2/";

  // ---------- Internal state ----------
  var accessToken   = null;
  var refreshToken  = null;
  var tokenExpiry  = 0;
  var cachedAccount = null;
  var passphrase    = null;      // memory

  var slices = {};

  // Subscribers for subtle auto-sync feedback (shell status dot pulse)
  var autoListeners = [];
  // A37 / A69c — listeners told which slices the last apply could not
  // write (a full store or a setter that threw): fn(names).
  var applyFailListeners = [];
  var lastApplyFailed = [];

  // Engine guards: never two pushes/pulls racing each other
  var pushInFlight = false;
  var pullInFlight = false;
  var reconcileInFlight = false;

  // sync #1: dirty generation counter. Incremented on EVERY
  // markDirty() — lets push() tell "the dirty flag I am about to
  // clear is still the one my payload was collected for" from
  // "an edit raced my upload and the flag now stands for NEWER,
  // unuploaded work". Without it, clearDirty() after a slow
  // upload silently stranded raced edits until the next
  // unrelated user action.
  var dirtyGen = 0;

  // v0.9 Part 4: timestamp of the last pull that PROVED the current
  // passphrase decrypts the cloud blob (or the cloud is empty).
  // Feeds ensureCloudReadable() — the push-side stale-passphrase
  // guard below.
  var lastSuccessfulPullAt = 0;

  // SY-D1 — OPTIMISTIC CONCURRENCY. Revision of the cloud blob whose
  // content this device has INCORPORATED (pulled, decrypted, applied):
  //   undefined = unknown (boot, disconnect, after a conflict)
  //   null      = the cloud is known to be EMPTY
  //   string    = Dropbox "rev" of the blob we last applied / uploaded
  // Every upload is conditional on it. If another device pushed in
  // between, Dropbox refuses the write and the engine pulls, merges
  // and retries — a device can no longer replace a blob it has not
  // seen (the lost-update hole: tab-hide and manual pushes uploaded
  // blind, and a clean closed-app proxy on the other device then
  // LWW-applied the stale copy over its own newer edit).
  var cloudRev;
  // null = not probed yet; true/false = can the browser read the
  // "dropbox-api-result" response header (it carries the rev)?
  var revHeaderWorks = null;

  // v0.7.1: debounced reconcile timer (one shot at a time)
  var debounceTimer = null;

  // Factory reset: suspension flag — freezes the ENTIRE engine
  // (pull/push/reconcile/auto-attempt entry gates) so nothing can
  // race the wipe.
  var suspended = false;

  // ---------- Base64 helpers ----------
  function b64encode(buf) {
    var bytes = new Uint8Array(buf);
    var str = "";
    for (var i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i]);
    return btoa(str);
  }

  function b64decode(b64) {
    var str = atob(b64);
    var bytes = new Uint8Array(str.length);
    for (var i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i);
    return bytes;
  }

  function b64urlEncode(buf) {
    return b64encode(buf)
      .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  // ---------- PKCE OAuth ----------
  function startOAuth() {
    var verifierBytes = new Uint8Array(32);
    crypto.getRandomValues(verifierBytes);
    var verifier = b64urlEncode(verifierBytes.buffer);

    sessionStorage.setItem("oros-pkce-verifier", verifier);

    var challengeInput = new TextEncoder().encode(verifier);
    return crypto.subtle.digest("SHA-256", challengeInput).then(function (digest) {
      var challenge = b64urlEncode(digest);
      // A single app (solo.js) runs orOS in a frame, and Dropbox's
      // sign-in page refuses to be framed: the window's top page goes
      // instead, and the shell page that takes the code sends it back
      // to the single app (soloReturn below).
      var nav = window;
      var solo = window.orosSolo && window.orosSolo.id;
      if (solo) {
        try {
          if (window.top !== window && window.top.location.origin === window.location.origin) nav = window.top;
          sessionStorage.setItem(SOLO_RETURN_KEY, "/" + solo + "/solo.html");
        } catch (e) { nav = window; }
      }
      nav.location.href = AUTH_URL +
        "?response_type=code" +
        "&client_id=" + encodeURIComponent(DROPBOX_APP_KEY) +
        "&redirect_uri=" + encodeURIComponent(redirectUri()) +
        "&token_access_type=offline" +
        "&code_challenge=" + encodeURIComponent(challenge) +
        "&code_challenge_method=S256";
    });
  }

  function redirectUri() {
    return window.location.origin + "/";
  }

  // Back from Dropbox to a single app that started the sign-in: the
  // tokens are in this origin's storage now, which the single app
  // shares. Only a "/<id>/solo.html" path is accepted.
  var SOLO_RETURN_KEY = "oros-solo-return";
  var soloLeft = false;            // this page is on its way back to a single app
  function soloReturn() {
    var to = "";
    try {
      to = sessionStorage.getItem(SOLO_RETURN_KEY) || "";
      sessionStorage.removeItem(SOLO_RETURN_KEY);
    } catch (e) { to = ""; }
    if (!/^\/[a-z0-9-]+\/solo\.html$/.test(to)) return false;
    soloLeft = true;
    window.location.replace(to);
    return true;
  }

  function handleOAuthRedirect() {
    var params = new URLSearchParams(window.location.search);
    var code = params.get("code");
    if (!code) {
      if (params.has("error")) soloReturn();   // sign-in cancelled from a single app
      return Promise.resolve(false);
    }

    var verifier = sessionStorage.getItem("oros-pkce-verifier");
    if (!verifier) return Promise.resolve(false);

    var body = new URLSearchParams({
      grant_type:    "authorization_code",
      code:          code,
      client_id:     DROPBOX_APP_KEY,
      redirect_uri:  redirectUri(),
      code_verifier: verifier
    });

    return fetch(TOKEN_API, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    })
      .then(function (res) {
        if (!res.ok) throw new Error("token exchange failed: " + res.status);
        return res.json();
      })
      .then(function (tokens) {
        sessionStorage.removeItem("oros-pkce-verifier");
        storeTokens(tokens);
        window.history.replaceState({}, "", "/");
        soloReturn();
        return true;
      })
      .catch(function (err) {
        console.warn("orOS sync: OAuth redirect handling failed:", err);
        sessionStorage.removeItem("oros-pkce-verifier");   // SY-R4: failed
                              // exchange leaves a dead verifier behind —
                              // symmetric with the success path, and a
                              // retry starts clean instead of stale.
        window.history.replaceState({}, "", "/");
        soloReturn();
        return false;
      });
  }

  function storeTokens(tokens) {
    accessToken  = tokens.access_token || null;
    refreshToken = tokens.refresh_token || refreshToken || null;
    tokenExpiry  = Date.now() + ((tokens.expires_in || 14400) - 300) * 1000;

    // SY-Q1: a full store must not turn a good token into a failed
    // refresh — the tokens above already serve this session.
    try {
      localStorage.setItem("oros-db-access",  accessToken  || "");
      localStorage.setItem("oros-db-refresh", refreshToken || "");
      localStorage.setItem("oros-db-expiry",  String(tokenExpiry));
    } catch (e) {
      console.warn("orOS sync: tokens not saved (storage full?):", e && e.name);
    }
  }

  function restoreTokens() {
    accessToken   = localStorage.getItem("oros-db-access")  || null;
    refreshToken  = localStorage.getItem("oros-db-refresh") || null;
    tokenExpiry  = parseInt(localStorage.getItem("oros-db-expiry") || "0", 10) || 0;
    cachedAccount = null;
    try {
      var acc = localStorage.getItem("oros-db-account");
      if (acc) cachedAccount = JSON.parse(acc);
    } catch (e) { cachedAccount = null; }
  }

  var refreshInFlight = null;

  function refreshAccessToken() {
    if (!refreshToken) return Promise.reject(new Error("not-connected"));

    // SP4: memoize the in-flight refresh. Concurrent API legs (pull
    // racing a push, several rpc() calls in one tick) each saw the
    // same expired token and fired their OWN refresh — the loser
    // could burn a rotating refresh_token and hard-fail with
    // "auth refresh failed". One flight at a time; everyone awaits
    // the same promise.
    if (refreshInFlight) return refreshInFlight;

    var body = new URLSearchParams({
      grant_type:    "refresh_token",
      refresh_token: refreshToken,
      client_id:     DROPBOX_APP_KEY
    });

    refreshInFlight = fetch(TOKEN_API, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString()
    })
      .then(function (res) {
        if (!res.ok) throw new Error("auth refresh failed: " + res.status);
        return res.json();
      })
      .then(function (tokens) {
        storeTokens(tokens);
        return accessToken;
      })
      .finally(function () {
        refreshInFlight = null;
      });
    return refreshInFlight;
  }

  function ensureFreshToken() {
    if (accessToken && Date.now() < tokenExpiry) return Promise.resolve(accessToken);
    return refreshAccessToken();
  }

  // ---------- Dropbox API wrappers ----------
  function rpc(endpoint, args) {
    return ensureFreshToken().then(function (token) {
      return fetch(RPC_API + endpoint, {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + token,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(args || {})
      });
    });
  }

  // DRV-PROG: a download body read in chunks, for a progress bar and a
  // Cancel (Files › Drive). Same bytes as res.arrayBuffer(); without
  // opts, or where the browser has no stream reader, it is that call.
  function bodyWithProgress(res, opts) {
    var onP = opts && typeof opts.onProgress === "function" ? opts.onProgress : null;
    var sig = opts && opts.signal ? opts.signal : null;
    if ((!onP && !sig) || !res.body || typeof res.body.getReader !== "function") return res.arrayBuffer();
    if (sig && sig.aborted) return Promise.reject(new Error("aborted"));
    var total = 0;
    try { total = parseInt(res.headers.get("content-length"), 10) || 0; } catch (e) { total = 0; }
    var reader = res.body.getReader(), parts = [], got = 0;
    function step() {
      if (sig && sig.aborted) { try { reader.cancel(); } catch (e) {} return Promise.reject(new Error("aborted")); }
      return reader.read().then(function (r) {
        if (r.done) {
          var out = new Uint8Array(got), at = 0;
          parts.forEach(function (c) { out.set(c, at); at += c.length; });
          return out.buffer;
        }
        parts.push(r.value);
        got += r.value.length;
        if (onP) { try { onP(got, total); } catch (e) {} }
        return step();
      });
    }
    return step();
  }

  function contentDownload(path) {
    return ensureFreshToken().then(function (token) {
      return fetch(CONTENT_API + "files/download", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + token,
          "Dropbox-API-Arg": JSON.stringify({ path: path })
        }
      });
    }).then(function (res) {
      // 409 = "path/not_found" — EMPTY CLOUD (first push, factory reset).
      // ALL callers branch on res.status === 409 themselves (pull →
      // {empty:true}, ensureCloudReadable → skip, changePassphrase →
      // accept-new). This wrapper must therefore NEVER throw on 409 —
      // v0.9.1 fix: the eager !res.ok throw made every 409 branch in
      // the engine unreachable and broke push-on-empty-cloud entirely.
      // Any OTHER non-ok status is a real failure and stays fatal.
      if (!res.ok && res.status !== 409) {
        console.warn("orOS sync: Dropbox download failed:", res.status);
        throw new Error("download failed: " + res.status);
      }
      return res;
    }).catch(function (err) {
      // Wrap only GENUINE network failures (fetch rejects with
      // TypeError when the request never lands). Our own status
      // errors must pass through intact — the old blanket wrap
      // disguised auth failures as "check your connection" and
      // broke the errorKey() mapping.
      if (err instanceof TypeError) {
        console.error("orOS sync: contentDownload network error:", err);
        throw new Error("network error: " + (err.message || "unknown"));
      }
      throw err;
    });
  }

  // SY-D1: `rev` makes the write CONDITIONAL (Dropbox native modes):
  //   string → {".tag":"update","update":rev}: lands only if the file
  //            is still at that revision;
  //   null   → "add": lands only if NO file exists at the path;
  //   undefined → plain overwrite (no caller left in the engine).
  // strict_conflict closes the documented soft spots of both modes
  // (deleted file, identical content). A refused write answers 409
  // with error_summary "path/conflict/…" — callers branch on it.
  function contentUpload(path, text, rev) {
    var arg = { path: path, mode: "overwrite", autorename: false, mute: true };
    if (rev === null) {
      arg.mode = "add";
      arg.strict_conflict = true;
    } else if (typeof rev === "string" && rev) {
      arg.mode = { ".tag": "update", "update": rev };
      arg.strict_conflict = true;
    }
    return ensureFreshToken().then(function (token) {
      return fetch(CONTENT_API + "files/upload", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + token,
          "Content-Type": "application/octet-stream",
          "Dropbox-API-Arg": JSON.stringify(arg)
        },
        body: text
      });
    });
  }

  // SY-D1: was this 409 a refused conditional write?
  function uploadConflict(res) {
    return res.json().catch(function () { return null; }).then(function (body) {
      var sum = (body && typeof body.error_summary === "string") ? body.error_summary : "";
      return { conflict: /conflict/.test(sum), summary: sum };
    });
  }

  // SY-D1: download the blob TOGETHER with its revision.
  // Resolves { text: string|null, rev: string|null|undefined }
  // (text null + rev null = empty cloud).
  // Fast path: the rev rides the download's own response header.
  // Fallback (header not readable): ask for the metadata FIRST, then
  // download. If another device pushes between the two calls we hold
  // NEWER content under an OLDER rev — the next conditional upload is
  // then refused and we simply pull again. The opposite order could
  // pair OLDER content with a NEWER rev, i.e. a silent overwrite.
  function revFromDownload(res) {
    try {
      var h = res.headers.get("dropbox-api-result");
      if (h) {
        var meta = JSON.parse(h);
        if (meta && typeof meta.rev === "string" && meta.rev) return meta.rev;
      }
    } catch (e) {}
    return undefined;
  }

  function fetchCloudBlobSlow() {
    return rpc("files/get_metadata", { path: BLOB_PATH })
      .then(function (res) {
        if (res.status === 409) return null;                 // no file (yet)
        if (!res.ok) throw new Error("metadata failed: " + res.status);
        return res.json().then(function (meta) {
          return (meta && typeof meta.rev === "string" && meta.rev) ? meta.rev : undefined;
        });
      })
      .then(function (revBefore) {
        return contentDownload(BLOB_PATH).then(function (res) {
          if (res.status === 409) return { text: null, rev: null };
          if (!res.ok) throw new Error("download failed: " + res.status);
          return res.text().then(function (text) {
            // A file that appeared AFTER the metadata call has no rev
            // we can vouch for → undefined (push will look again).
            return { text: text, rev: (revBefore === null) ? undefined : revBefore };
          });
        });
      });
  }

  function fetchCloudBlob() {
    if (revHeaderWorks === false) return fetchCloudBlobSlow();
    return contentDownload(BLOB_PATH).then(function (res) {
      if (res.status === 409) return { text: null, rev: null };
      if (!res.ok) throw new Error("download failed: " + res.status);
      var rev = revFromDownload(res);
      if (rev === undefined) {
        revHeaderWorks = false;
        return fetchCloudBlobSlow();
      }
      revHeaderWorks = true;
      return res.text().then(function (text) { return { text: text, rev: rev }; });
    });
  }

  function getUserInfo() {
    if (cachedAccount) return Promise.resolve(cachedAccount);
    return rpc("users/get_current_account", {})
      .then(function (res) {
        if (!res.ok) throw new Error("account info failed: " + res.status);
        return res.json();
      })
      .then(function (info) {
        cachedAccount = { email: info.email, name: info.name.display_name };
        try { localStorage.setItem("oros-db-account", JSON.stringify(cachedAccount)); } catch (e) {}
        return cachedAccount;
      });
  }

  // ---------- v0.10 — UNIFIED STORAGE ADAPTER (Vault Drive, Wave 2) ----------
  // Bible rule: orOS applications MUST NEVER call provider APIs
  // directly — they talk to THIS surface only. Dropbox is today's
  // implementation; any provider satisfying the same contract is a
  // drop-in replacement. Contract:
  //   storage.putObject(key, blob, knownRev?) — upload opaque bytes
  //     (knownRev: undefined = overwrite, null = create only, rev =
  //     replace only that revision; refused → "storage-conflict").
  //     The condition is enforced by the provider itself (Dropbox
  //     write modes "add" / "update" + strict_conflict) — atomic.
  //   storage.getObject(key, opts?) → Promise<ArrayBuffer|null>
  //     (null = object missing — never an error). opts (DRV-PROG):
  //     onProgress(received, total) while the body streams in (total
  //     0 = unknown), signal: an AbortSignal that stops the read
  //     (rejects "aborted"). Without opts the body is read at once.
  //   storage.deleteObject(key) → Promise<true> (gone = success).
  //   storage.listPrefix(prefix) → Promise<string[]> (relative keys).
  //   storage.listInfo(prefix) → Promise<[{ key, size, modified }]>
  //     (files only; modified = ms when the provider stored the
  //     content, 0 = unknown). VD-GC uses it.
  //   storage.getRevision(key) → Promise<string|null>.
  // Chunked uploads LIVE INSIDE the adapter (upload sessions);
  // callers always pass ONE whole Blob. Content is expected to be
  // ALREADY ENCRYPTED — the adapter never sees plaintext.

  var ADAPTER_ROOT    = "/vault";
  var SESSION_CHUNK   = 4 * 1024 * 1024;    // 4 MiB per session append
  var SINGLE_SHOT_MAX = 150 * 1024 * 1024;  // Dropbox single-upload cap

  function adapterPath(key) {
    return ADAPTER_ROOT + "/" + String(key).replace(/^\/+/, "");
  }

  function adapterEnsureConnected() {
    if (suspended)      return Promise.reject(new Error("engine-suspended"));
    if (moving)         return Promise.reject(new Error("push already in flight"));   // W4 move
    if (!isConnected()) return Promise.reject(new Error("not-connected"));
    return Promise.resolve();
  }

  // SY-D4: the adapter's conditional write is the provider's own
  // (same modes as the blob, SY-D1), not read-rev-compare-write:
  //   knownRev undefined → plain overwrite (immutable objects)
  //   knownRev null      → "add": the key must NOT exist yet
  //   knownRev string    → "update": the key must still be at that rev
  // Read-then-write left a window in which another device's write was
  // silently replaced — and vault.js treats a path missing from the
  // manifest as a remote deletion.
  function adapterCommit(path, knownRev) {
    var c = { path: path, mode: "overwrite", autorename: false, mute: true };
    if (knownRev === null) {
      c.mode = "add";
      c.strict_conflict = true;
    } else if (typeof knownRev === "string" && knownRev) {
      c.mode = { ".tag": "update", "update": knownRev };
      c.strict_conflict = true;
    }
    return c;
  }

  function adapterUploadOnce(path, body, knownRev) {
    return ensureFreshToken().then(function (token) {
      return fetch(CONTENT_API + "files/upload", {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + token,
          "Content-Type": "application/octet-stream",
          "Dropbox-API-Arg": JSON.stringify(adapterCommit(path, knownRev))
        },
        body: body
      });
    });
  }

  function adapterSessionCall(endpoint, apiArg, chunk) {
    return ensureFreshToken().then(function (token) {
      return fetch(CONTENT_API + endpoint, {
        method: "POST",
        headers: {
          "Authorization": "Bearer " + token,
          "Content-Type": "application/octet-stream",
          "Dropbox-API-Arg": JSON.stringify(apiArg)
        },
        body: chunk
      });
    });
  }

  // No-size-limit upload: session start (first chunk) → append_v2
  // (4 MiB pieces) → finish (commit). The whole Blob still lives in
  // RAM (SubtleCrypto has no streaming) — documented Wave 2 limit.
  // SY-5: the Dropbox endpoints are "files/upload_session/…" (singular).
  // The plural spelling used here answers 404, so no object above
  // SINGLE_SHOT_MAX (150 MB) could ever be uploaded.
  function adapterUploadSession(path, blob, knownRev) {
    var sessionId = null;
    var offset = 0;
    var first = blob.slice(0, SESSION_CHUNK);

    return adapterSessionCall("files/upload_session/start", { close: false }, first)
      .then(function (res) {
        if (!res.ok) throw new Error("session start failed: " + res.status);
        offset += first.size;
        return res.json();
      })
      .then(function (started) {
        sessionId = started.session_id;
        function appendNext() {
          if (offset >= blob.size) return Promise.resolve();
          var chunk = blob.slice(offset, offset + SESSION_CHUNK);
          var arg = { cursor: { session_id: sessionId, offset: offset }, close: false };
          return adapterSessionCall("files/upload_session/append_v2", arg, chunk)
            .then(function (res) {
              if (!res.ok) throw new Error("session append failed: " + res.status);
              offset += chunk.size;
              return appendNext();
            });
        }
        return appendNext();
      })
      .then(function () {
        var arg = {
          cursor: { session_id: sessionId, offset: offset },
          commit: adapterCommit(path, knownRev)      // SY-D4
        };
        return adapterSessionCall("files/upload_session/finish", arg, new Blob([]));
      })
      .then(function (res) {
        if (res.status === 409 && knownRev !== undefined) {
          return uploadConflict(res).then(function (c) {
            throw new Error(c.conflict ? "storage-conflict"
                                       : "session finish failed: 409 " + c.summary);
          });
        }
        if (!res.ok) throw new Error("session finish failed: " + res.status);
        return res.json().catch(function () { return null; });
      });
  }

  function adapterRevision(key) {
    return rpc("files/get_metadata", { path: adapterPath(key) })
      .then(function (res) {
        if (res.status === 409) return null;   // not found — no revision
        if (!res.ok) throw new Error("metadata failed: " + res.status);
        return res.json();
      })
      .then(function (meta) { return meta ? (meta.rev || "") : null; });
  }

  // info: true = [{ key, size, modified (ms since 1970, 0 = unknown) }]
  // for the files only (VD-GC), else the keys as before.
  function adapterList(prefix, info) {
    var base = adapterPath(prefix || "");
    var out = [];
    function page(cursor) {
      var req = cursor
        ? rpc("files/list_folder/continue", { cursor: cursor })
        : rpc("files/list_folder", { path: ADAPTER_ROOT, recursive: true, limit: 2000 });
      return req
        .then(function (res) {
          if (res.status === 409) return { entries: [], has_more: false };  // no /vault yet
          if (!res.ok) throw new Error("list failed: " + res.status);
          return res.json();
        })
        .then(function (listing) {
          (listing.entries || []).forEach(function (e) {
            if (!e.path_lower) return;
            if (e.path_lower.indexOf(base) === 0 && e.path_lower !== base + "/") {
              var k = e.path_lower.slice(ADAPTER_ROOT.length + 1);
              if (!info) out.push(k);
              else if (e[".tag"] === "file") {
                out.push({ key: k, size: +e.size || 0, modified: Date.parse(e.server_modified || "") || 0 });
              }
            }
          });
          if (listing.has_more && listing.cursor) return page(listing.cursor);
          return out;
        });
    }
    return page(null);
  }

  // Raw Dropbox implementation of the storage contract. The engine's
  // facade (storageAdapter, below the provider) checks the engine
  // gates first and hands every call one whole Blob.
  var dropboxStorage = {
    putObject: function (key, blob, knownRev) {
      var path = adapterPath(key);
      // knownRev: undefined = unconditional (immutable content-
      // addressed objects), null = "must not exist yet", string =
      // "must still be at this revision" (SY-D4, adapterCommit).
      // A refused conditional write rejects with "storage-conflict".
      if (blob.size > SINGLE_SHOT_MAX) return adapterUploadSession(path, blob, knownRev);
      // SY-2: the single-shot leg returned the raw Response and
      // nobody looked at it — a 401/429/507 resolved as success
      // (the session leg already throws). Same contract now.
      return adapterUploadOnce(path, blob, knownRev).then(function (res) {
        if (res.status === 409 && knownRev !== undefined) {
          return uploadConflict(res).then(function (c) {
            throw new Error(c.conflict ? "storage-conflict"
                                       : "upload failed: 409 " + c.summary);
          });
        }
        if (!res.ok) throw new Error("upload failed: " + res.status);
        return res;
      });
    },

    getObject: function (key, opts) {
      return contentDownload(adapterPath(key)).then(function (res) {
        if (res.status === 409) return null;   // missing — honest null
        if (!res.ok) throw new Error("download failed: " + res.status);
        return bodyWithProgress(res, opts);    // BINARY — never .text()
      });
    },

    deleteObject: function (key) {
      return rpc("files/delete_v2", { path: adapterPath(key) }).then(function (res) {
        if (res.ok || res.status === 409) return true;  // gone = deleted
        throw new Error("delete failed: " + res.status);
      });
    },

    listPrefix: function (prefix) { return adapterList(prefix); },

    // VD-GC: server_modified is when Dropbox stored this content.
    // Uploading the very same bytes again does not change it.
    listInfo: function (prefix) { return adapterList(prefix, true); },

    getRevision: function (key) { return adapterRevision(key); }
  };

  // ---------- Dropbox: blob, backups, wipe, revoke ----------
  // SY-D1: conditional blob upload. Resolves { rev } (rev undefined =
  // the provider did not tell us); a refused write rejects with
  // "cloud-changed", any other failure with "upload failed: …".
  function dropboxBlobPut(text, rev) {
    return contentUpload(BLOB_PATH, text, rev).then(function (res) {
      if (res.status === 409) {
        return uploadConflict(res).then(function (c) {
          throw new Error(c.conflict ? "cloud-changed"
                                     : "upload failed: 409 " + c.summary);
        });
      }
      if (!res.ok) throw new Error("upload failed: " + res.status);
      return res.json().catch(function () { return null; }).then(function (meta) {
        return { rev: (meta && typeof meta.rev === "string" && meta.rev) ? meta.rev : undefined };
      });
    });
  }

  // Blob text only (no revision): null = empty cloud.
  function dropboxBlobRead() {
    return contentDownload(BLOB_PATH).then(function (res) {
      if (res.status === 409) return null;
      if (!res.ok) throw new Error("download failed: " + res.status);
      return res.text();
    });
  }

  // Backups live next to the blob as "orOS-backup-<stamp>.json".
  // Names travel WITHOUT a leading slash.
  function dropboxBackupCopy(name) {
    return rpc("files/copy_v2", { from_path: BLOB_PATH, to_path: "/" + name })
      .then(function (res) { return !!(res && res.ok); });
  }

  // Resolves [{ name, size, modified }] (unsorted); [] when the
  // folder cannot be listed.
  function dropboxBackupList() {
    return rpc("files/list_folder", { path: "", recursive: false })
      .then(function (res) { return res.ok ? res.json() : { entries: [] }; })
      .then(function (listing) {
        return (listing.entries || [])
          .filter(function (e) { return e.name && e.name.indexOf(BACKUP_PREFIX.slice(1)) === 0; })
          .map(function (e) {
            return { name: e.name, size: e.size || 0, modified: e.server_modified || "" };
          });
      });
  }

  function dropboxBackupGet(name) {
    return contentDownload("/" + name).then(function (res) {
      if (res.status === 409) return null;
      if (!res.ok) throw new Error("download failed: " + res.status);
      return res.text();
    });
  }

  function dropboxBackupDelete(name) {
    return rpc("files/delete_v2", { path: "/" + name }).then(function (res) {
      if (res.ok || res.status === 409) return true;
      throw new Error("delete failed: " + res.status);
    });
  }

  // Factory reset: delete every orOS file (blob, backups, the Vault
  // Drive folder). Best-effort per file. Resolves the number of paths.
  // keepBlob (SOS-1): the blob stays, because it now holds an SOS or
  // reset signal. /transfer (Transfer's sealed packs) goes too.
  function dropboxWipeAll(keepBlob) {
    function delAll(paths) {
      return paths.reduce(function (chain, p) {
        return chain.then(function () {
          return rpc("files/delete_v2", { path: p }).catch(function () {});
        });
      }, Promise.resolve());
    }

    return rpc("files/list_folder", { path: "", recursive: false })
      .then(function (res) { return res.ok ? res.json() : { entries: [] }; })
      .catch(function () { return { entries: [] }; })
      .then(function (listing) {
        // SY-1: ADAPTER_ROOT ("/vault") is a FOLDER, so the name
        // filter below never matched it: every Vault Drive object
        // and its manifest survived a "brand new OS" reset. One
        // delete_v2 on the folder removes it recursively (409 when
        // it never existed — harmless).
        var paths = keepBlob ? [ADAPTER_ROOT, DROP_ROOT] : [BLOB_PATH, ADAPTER_ROOT, DROP_ROOT];   // direct delete even if listing failed
        var blobLower = BLOB_PATH.toLowerCase();
        (listing.entries || []).forEach(function (e) {
          if (e.path_lower && e.name && e.name.indexOf("orOS-") === 0 &&
              e.path_lower !== blobLower &&
              paths.indexOf(e.path_lower) === -1) paths.push(e.path_lower);
        });
        return delAll(paths).then(function () { return paths.length; });
      });
  }

  // Server-side revoke of this device's token. Never rejects:
  // resolves true / false. timeoutMs (optional) gives up waiting.
  function dropboxRevoke(timeoutMs) {
    var call = rpc("auth/token/revoke", {})
      .then(function (res) { return !!res.ok; })
      .catch(function () { return false; });
    if (!timeoutMs) return call;
    return Promise.race([call, new Promise(function (r) {
      setTimeout(function () { r(false); }, timeoutMs);
    })]);
  }

  function dropboxDisconnect() {
    accessToken  = null;
    refreshToken = null;
    tokenExpiry  = 0;
    cachedAccount = null;
    localStorage.removeItem("oros-db-access");
    localStorage.removeItem("oros-db-refresh");
    localStorage.removeItem("oros-db-expiry");
    localStorage.removeItem("oros-db-account");
  }

  // ---------- SYNC PROVIDER CONTRACT (WebDAV W1) ----------
  // The engine (pull, push, backups, wipe, passphrase change) and the
  // Vault reach the cloud ONLY through `provider`: dropboxProvider
  // (the default) or webdavProvider (WebDAV W2), one at a time.
  //   id                         — "dropbox" | "webdav"
  //   restore()                  — boot: load saved credentials
  //   isConnected() → bool
  //   connect()                  — start sign-in (may navigate away)
  //   handleRedirect() → Promise<bool>  — finish a sign-in on boot
  //   disconnect()               — forget credentials on this device
  //   account() → Promise<{ email, name }>
  //   blobGet() → Promise<{ text, rev }>
  //       text null + rev null = empty cloud; rev undefined = the
  //       provider could not vouch for a revision (push re-learns).
  //       Text and rev MUST describe the same content (SY-D1).
  //   blobRead() → Promise<text|null>   — no revision needed
  //   blobPut(text, rev) → Promise<{ rev }>
  //       rev null = create only, string = replace only that
  //       revision, enforced by the server itself (A36).
  //       Refused → rejects "cloud-changed".
  //   backupCopy(name) → Promise<bool>  — server-side copy of the blob
  //   backupList() → Promise<[{ name, size, modified }]>
  //   backupGet(name) → Promise<text|null>
  //   backupDelete(name) → Promise<true>
  //   wipeAll(keepBlob?) → Promise<number> — every orOS file + the Vault
  //       (keepBlob: all but the blob, which holds an SOS-1 signal)
  //   revoke(timeoutMs?) → Promise<bool> — never rejects
  //   storage                    — the Vault Drive object contract
  // Network failures reject with "network error: …"; auth failures
  // carry the status (errorKey maps both). The blob stays an opaque
  // ciphertext string: providers never parse it, so new envelope
  // fields travel untouched.
  var dropboxProvider = {
    id:             "dropbox",
    restore:        restoreTokens,
    isConnected:    function () { return !!(accessToken || refreshToken); },
    connect:        startOAuth,
    handleRedirect: handleOAuthRedirect,
    disconnect:     dropboxDisconnect,
    account:        getUserInfo,
    blobGet:        fetchCloudBlob,
    blobRead:       dropboxBlobRead,
    blobPut:        dropboxBlobPut,
    backupCopy:     dropboxBackupCopy,
    backupList:     dropboxBackupList,
    backupGet:      dropboxBackupGet,
    backupDelete:   dropboxBackupDelete,
    wipeAll:        dropboxWipeAll,
    revoke:         dropboxRevoke,
    space:          dropboxSpace,
    storage:        dropboxStorage
  };

  var provider = dropboxProvider;

  // ---------- WebDAV provider (WebDAV W2) ----------
  // Nextcloud, ownCloud, Synology, QNAP or any WebDAV server this
  // browser may reach directly: the server must answer CORS for this
  // origin and expose the ETag header (W3 adds the relay for servers
  // that do not). Same blob, same Vault, same rules as Dropbox:
  //   ETag = revision; create only = If-None-Match: *; replace only
  //   that revision = If-Match: <etag>; refused = 412 (A36, SY-D4).
  // connectWebdav() proves all of this on the real server before it
  // saves anything (davProbe): a server that ignores the conditions
  // would let two devices overwrite each other in silence.
  // Layout under <url><dir> (default "/orOS"): orOS-data.json,
  // orOS-backup-*.json, vault/<key>. The app password stays on this
  // device in localStorage, like the Dropbox tokens; it is never in a
  // synced slice and a factory reset removes it (oros-* sweep).
  // W3: a server without CORS can be reached through the orOS relay
  // (relay/dav.js), only when the user turns it on (conf.relay): the
  // app password then passes through the relay on every request; the
  // data is already end-to-end encrypted.
  var DAV_CONF_KEY = "oros-dav-conf";      // { url, user, dir, relay? }
  var DAV_PASS_KEY = "oros-dav-pass";
  var DAV_ROOT     = "vault";
  var DAV_RELAY    = "https://oros-mail-relay.koulaxizis.workers.dev/dav";   // = mail.js
  var DAV_PROPFIND = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop>' +
    "<d:resourcetype/><d:getcontentlength/><d:getlastmodified/><d:getetag/></d:prop></d:propfind>";
  var davConf = null;
  var davPass = null;

  function davRestore() {
    davConf = null;
    davPass = null;
    try {
      var c = JSON.parse(localStorage.getItem(DAV_CONF_KEY) || "null");
      var p = localStorage.getItem(DAV_PASS_KEY);
      if (c && typeof c.url === "string" && typeof c.user === "string" && p) {
        davConf = { url: c.url, user: c.user, dir: typeof c.dir === "string" ? c.dir : "/orOS", relay: c.relay === true };
        davPass = p;
      }
    } catch (e) { davConf = null; davPass = null; }
  }

  function davDisconnect() {
    davConf = null;
    davPass = null;
    localStorage.removeItem(DAV_CONF_KEY);
    localStorage.removeItem(DAV_PASS_KEY);
  }

  // A folder typed by the user → "/a/b" (no "..", no empty parts).
  function davNormDir(d) {
    var parts = String(d == null ? "" : d).split("/").filter(function (x) { return x !== "" && x !== "."; });
    if (parts.some(function (x) { return x === ".."; })) throw new Error("dav-url");
    if (!parts.length) parts = ["orOS"];
    return "/" + parts.join("/");
  }

  // https only (an https page cannot call http anyway); plain http is
  // accepted for this computer only (a local test server).
  function davNormConf(form) {
    var u;
    try { u = new URL(String((form && form.url) || "").trim()); } catch (e) { throw new Error("dav-url"); }
    var local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) throw new Error("dav-url");
    if (u.username || u.password || u.search || u.hash) throw new Error("dav-url");
    var relay = !!(form && form.relay);
    if (relay && (u.protocol !== "https:" || local)) throw new Error("dav-relay-target");
    var conf = {
      url: u.origin + u.pathname.replace(/\/+$/, ""),
      user: String((form && form.user) || "").trim(),
      dir: davNormDir(form && form.dir)
    };
    if (relay) conf.relay = true;
    return conf;
  }

  function davEnc(rel) {
    return String(rel).split("/").map(function (x) { return encodeURIComponent(x); }).join("/");
  }
  function davBaseUrl(conf) { return conf.url + davEnc(conf.dir); }
  function davUrl(conf, rel) { return davBaseUrl(conf) + (rel ? "/" + davEnc(rel) : ""); }

  function davAuth(user, pass) {
    return "Basic " + b64encode(new TextEncoder().encode(user + ":" + pass).buffer);
  }

  // One request. opts: { headers, body, abs (full URL), conf, pass }.
  // A request that never lands (offline, or refused by CORS — the
  // browser cannot tell them apart) rejects "network error: …".
  function davReq(method, rel, opts) {
    opts = opts || {};
    var conf = opts.conf || davConf, pass = opts.conf ? opts.pass : davPass;
    if (!conf) return Promise.reject(new Error("not-connected"));
    var h = { "Authorization": davAuth(conf.user, pass) };
    var extra = opts.headers || {};
    Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
    var target = opts.abs || davUrl(conf, rel);
    if (conf.relay) h["X-Oros-Target"] = target;
    return fetch(conf.relay ? DAV_RELAY : target, {
      method: method, headers: h, body: opts.body, credentials: "omit", cache: "no-store"
    }).then(function (res) {
      return conf.relay ? davRelayed(res) : res;
    }, function (err) {
      if (err instanceof TypeError) throw new Error("network error: " + (err.message || "unknown"));
      throw err;
    });
  }

  // The relay's own refusals (X-Oros-Error) and the redirects it
  // reports instead of following (X-Oros-Status) become reasons;
  // everything else is the server's answer as it is.
  function davRelayed(res) {
    if (res.headers.get("X-Oros-Status")) throw new Error("dav-moved");
    var code = res.headers.get("X-Oros-Error");
    if (!code) return res;
    if (code === "too-big") throw new Error("dav-too-big");
    if (code === "bad-target" || code === "port") throw new Error("dav-relay-target");
    throw new Error("network error: relay " + code);   // rate, timeout, upstream: try again later
  }

  function davOk(res, what) {
    if (res.status === 401 || res.status === 403) throw new Error("auth failed: " + res.status);
    if (!res.ok) throw new Error(what + " failed: " + res.status);
    return res;
  }

  // Quoted, exactly as the server compares it in If-Match. A weak
  // ETag (W/"…") never matches If-Match: davProbe refuses such servers.
  function davEtag(v) {
    if (typeof v !== "string") return undefined;
    v = v.trim();
    if (!v) return undefined;
    if (/^W\//.test(v) || v.charAt(0) === '"') return v;
    return '"' + v + '"';
  }
  function davEtagOf(res) { return davEtag(res.headers.get("ETag") || ""); }

  // ---- multistatus parsing (no DOMParser: tolerant of any prefix) ----
  function davXmlText(s) {
    return String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
      .replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, function (m, e) {
        var l = e.toLowerCase();
        if (l === "lt") return "<"; if (l === "gt") return ">"; if (l === "quot") return '"';
        if (l === "apos") return "'"; if (l === "amp") return "&";
        var n = l.charAt(1) === "x" ? parseInt(l.slice(2), 16) : parseInt(l.slice(1), 10);
        return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
      }).trim();
  }
  function davTag(s, name) {
    var m = new RegExp("<(?:[A-Za-z0-9_-]+:)?" + name + "(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z0-9_-]+:)?" + name + ">", "i").exec(s);
    return m ? m[1] : "";
  }
  function davHasTag(s, name) {
    return new RegExp("<(?:[A-Za-z0-9_-]+:)?" + name + "[\\s/>]", "i").test(s);
  }
  function davPathOf(href) {
    var p = href;
    var m = /^https?:\/\/[^/]+(\/[^?#]*)?/i.exec(href);
    if (m) p = m[1] || "/";
    try { p = decodeURIComponent(p); } catch (e) {}
    return p.replace(/\/+$/, "");
  }

  // Children of the folder `rel` under the base: [{ rel, name, dir,
  // size, modified, etag }]. null = the folder does not exist.
  function davChildren(rel) {
    var basePath = davPathOf(davBaseUrl(davConf));
    var self = basePath + (rel ? "/" + rel : "");
    return davReq("PROPFIND", rel, {
      headers: { "Depth": "1", "Content-Type": "application/xml; charset=utf-8" },
      body: DAV_PROPFIND
    }).then(function (res) {
      if (res.status === 404) return null;
      davOk(res, "list");
      return res.text();
    }).then(function (xml) {
      if (xml === null) return null;
      var out = [];
      var re = /<(?:[A-Za-z0-9_-]+:)?response[\s>][\s\S]*?<\/(?:[A-Za-z0-9_-]+:)?response>/gi, m;
      while ((m = re.exec(xml))) {
        var r = m[0];
        var p = davPathOf(davXmlText(davTag(r, "href")));
        if (p === self || p.indexOf(self + "/") !== 0) continue;
        var childRel = p.slice(basePath.length + 1);
        out.push({
          rel: childRel,
          name: childRel.split("/").pop(),
          dir: davHasTag(davTag(r, "resourcetype"), "collection"),
          size: parseInt(davXmlText(davTag(r, "getcontentlength")), 10) || 0,
          modified: davXmlText(davTag(r, "getlastmodified")),
          etag: davEtag(davXmlText(davTag(r, "getetag")))
        });
      }
      return out;
    });
  }

  // MKCOL every missing folder from the base down to `rel` (the base
  // folder itself included). 405 = already there.
  function davMkcols(conf, pass, rel) {
    var parts = conf.dir.split("/").filter(Boolean).map(function (x, i, a) {
      return { abs: conf.url + davEnc("/" + a.slice(0, i + 1).join("/")) };
    });
    var acc = [];
    String(rel || "").split("/").filter(Boolean).forEach(function (x) {
      acc.push(x);
      parts.push({ abs: davUrl(conf, acc.join("/")) });
    });
    return parts.reduce(function (chain, p) {
      return chain.then(function () {
        return davReq("MKCOL", null, { abs: p.abs + "/", conf: conf, pass: pass }).then(function (res) {
          if (res.ok || res.status === 405) return;
          davOk(res, "mkcol");
        });
      });
    }, Promise.resolve());
  }

  function davParentOf(rel) {
    var i = rel.lastIndexOf("/");
    return i === -1 ? "" : rel.slice(0, i);
  }

  // PUT with a condition; a missing parent folder (409 / 404) is
  // created once and the write tried again.
  function davPut(rel, body, cond) {
    var h = { "Content-Type": "application/octet-stream" };
    if (cond === null) h["If-None-Match"] = "*";
    else if (typeof cond === "string" && cond) h["If-Match"] = cond;
    function put() { return davReq("PUT", rel, { headers: h, body: body }); }
    return put().then(function (res) {
      if (res.status !== 409 && res.status !== 404) return res;
      return davMkcols(davConf, davPass, davParentOf(rel)).then(put);
    });
  }

  // Nextcloud chunked upload for big Vault objects: pieces go into
  // remote.php/dav/uploads/<user>/<id>, then one MOVE of ".file" puts
  // them together at the target (Nextcloud's v2, and v1 too). Only for
  // plain overwrites (immutable objects): a conditional write stays one
  // PUT, so If-Match keeps its meaning. Resolves null when this server
  // takes no chunks (refused, or blocked by CORS): the caller then
  // sends the single PUT.
  var DAV_CHUNK = 10 * 1024 * 1024;
  function davChunkBase(conf) {
    var m = conf && /^(.*?\/remote\.php\/dav)\/files\/([^/]+)(?:\/|$)/.exec(conf.url);
    return m ? m[1] + "/uploads/" + m[2] : null;
  }
  function davPutChunked(rel, blob) {
    var dest = davUrl(davConf, rel);
    var dir = davChunkBase(davConf) + "/oros-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    var hd = { "Destination": dest };
    function fallback(err) {
      if (!/^network error/.test(err && err.message)) throw err;
      return null;
    }
    function cleanup(out) {
      return davReq("DELETE", null, { abs: dir + "/" }).catch(function () {}).then(function () { return out; });
    }
    return davReq("MKCOL", null, { abs: dir, headers: hd }).then(function (res) {
      if (res.status === 401 || res.status === 403) davOk(res, "upload");
      if (!res.ok) return null;
      var n = 0, offset = 0;
      function next() {
        if (offset >= blob.size) return Promise.resolve();
        var piece = blob.slice(offset, offset + DAV_CHUNK);
        n += 1;
        return davReq("PUT", null, {
          abs: dir + "/" + ("0000" + n).slice(-5),
          headers: { "Destination": dest, "Content-Type": "application/octet-stream" },
          body: piece
        }).then(function (r) { davOk(r, "upload"); offset += piece.size; return next(); });
      }
      function move() { return davReq("MOVE", null, { abs: dir + "/.file", headers: hd }); }
      return next().then(move).then(function (r) {
        if (r.status !== 409 && r.status !== 404) return r;
        return davMkcols(davConf, davPass, davParentOf(rel)).then(move);
      }).then(function (r) {
        if (r.ok) return r;
        return cleanup(null).then(function () { return davOk(r, "upload"); });
      }, function (err) {
        return cleanup(null).then(function () { return fallback(err); });
      });
    }, fallback);
  }

  function davGetText(rel) {
    return davReq("GET", rel).then(function (res) {
      if (res.status === 404) return null;
      davOk(res, "download");
      return res.text();
    });
  }

  function davDelete(rel, dir) {
    return davReq("DELETE", null, { abs: davUrl(davConf, rel) + (dir ? "/" : "") }).then(function (res) {
      if (res.ok || res.status === 404) return true;
      davOk(res, "delete");
      return true;
    });
  }

  var BLOB_NAME = BLOB_PATH.slice(1);

  function davBlobGet() {
    return davReq("GET", BLOB_NAME).then(function (res) {
      if (res.status === 404) return { text: null, rev: null };
      davOk(res, "download");
      var rev = davEtagOf(res);
      return res.text().then(function (text) { return { text: text, rev: rev }; });
    });
  }

  function davBlobPut(text, rev) {
    return davPut(BLOB_NAME, text, rev).then(function (res) {
      if (res.status === 412) throw new Error("cloud-changed");
      davOk(res, "upload");
      return { rev: davEtagOf(res) };
    });
  }

  function davBackupCopy(name) {
    return davReq("COPY", BLOB_NAME, {
      headers: { "Destination": davUrl(davConf, name), "Overwrite": "F" }
    }).then(function (res) { return !!res.ok; });
  }

  function davBackupList() {
    return davChildren("").then(function (list) {
      return (list || []).filter(function (e) {
        return !e.dir && e.name.indexOf(BACKUP_PREFIX.slice(1)) === 0;
      }).map(function (e) { return { name: e.name, size: e.size, modified: e.modified }; });
    });
  }

  function davWipeAll(keepBlob) {   // keepBlob: see dropboxWipeAll
    return davChildren("").catch(function () { return null; }).then(function (list) {
      var doomed = keepBlob ? [{ rel: DAV_ROOT, dir: true }] : [{ rel: BLOB_NAME, dir: false }, { rel: DAV_ROOT, dir: true }];
      (list || []).forEach(function (e) {
        if (e.name.indexOf("orOS-") === 0 && e.rel !== BLOB_NAME) doomed.push({ rel: e.rel, dir: e.dir });
      });
      return doomed.reduce(function (chain, d) {
        return chain.then(function () { return davDelete(d.rel, d.dir).catch(function () {}); });
      }, Promise.resolve()).then(function () { return doomed.length; });
    });
  }

  // Nextcloud can delete the app password that signs these requests;
  // other servers have no such call (the user removes it there).
  function davRevoke(timeoutMs) {
    if (!davConf || !/\/remote\.php\//.test(davConf.url)) return Promise.resolve(false);
    var server = davConf.url.replace(/\/remote\.php\/.*$/, "");   // keeps a subfolder install's path
    var call = davReq("DELETE", null, {
      abs: server + "/ocs/v2.php/core/apppassword",
      headers: { "OCS-APIRequest": "true" }
    }).then(function (res) { return !!res.ok; }).catch(function () { return false; });
    if (!timeoutMs) return call;
    return Promise.race([call, new Promise(function (r) {
      setTimeout(function () { r(false); }, timeoutMs);
    })]);
  }

  function davAccount() {
    if (!davConf) return Promise.reject(new Error("not-connected"));
    var host = davConf.url.replace(/^https?:\/\/([^/]+).*$/, "$1");
    return Promise.resolve({ email: davConf.user + "@" + host, name: davConf.user });
  }

  // SPACE-1: the space the server reports for this account (RFC 4331
  // quota properties on the orOS folder). Nextcloud answers a negative
  // quota-available-bytes when there is no limit (or it does not know):
  // total is then null. null = the server reports neither property.
  var DAV_QUOTA = '<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop>' +
    "<d:quota-available-bytes/><d:quota-used-bytes/></d:prop></d:propfind>";
  function davQuotaOf(xml) {
    var avail = parseFloat(davXmlText(davTag(xml, "quota-available-bytes")));
    var used = parseFloat(davXmlText(davTag(xml, "quota-used-bytes")));
    var u = isFinite(used) && used >= 0 ? used : null;
    var a = isFinite(avail) && avail >= 0 ? avail : null;
    if (u === null && a === null) return null;
    return { used: u, total: (a !== null && u !== null) ? u + a : null, free: a };
  }
  function davSpace() {
    if (!davConf) return Promise.reject(new Error("not-connected"));
    return davReq("PROPFIND", null, {
      abs: davBaseUrl(davConf) + "/",
      headers: { "Depth": "0", "Content-Type": "application/xml; charset=utf-8" },
      body: DAV_QUOTA
    }).then(function (res) {
      if (res.status === 404) return null;
      davOk(res, "space");
      return res.text().then(davQuotaOf);
    });
  }

  function davKey(key) { return DAV_ROOT + "/" + String(key).replace(/^\/+/, ""); }

  // Every object key under `prefix` (folders walked one level at a
  // time: many servers refuse Depth: infinity). info: true = files as
  // { key, size, modified (ms, 0 = unknown) }.
  function davList(prefix, info) {
    var out = [];
    function walk(rel) {
      return davChildren(rel).then(function (list) {
        return (list || []).reduce(function (chain, e) {
          return chain.then(function () {
            if (e.dir) return walk(e.rel);
            var k = e.rel.slice(DAV_ROOT.length + 1);
            if (k.indexOf(prefix || "") !== 0) return;
            out.push(info ? { key: k, size: e.size, modified: Date.parse(e.modified || "") || 0 } : k);
          });
        }, Promise.resolve());
      });
    }
    return walk(DAV_ROOT).then(function () { return out; });
  }

  var davStorage = {
    putObject: function (key, blob, knownRev) {
      var rel = davKey(key);
      var big = knownRev === undefined && blob && blob.size > DAV_CHUNK && davChunkBase(davConf);
      var sent = big ? davPutChunked(rel, blob).then(function (res) {
        return res || davPut(rel, blob, knownRev);
      }) : davPut(rel, blob, knownRev);
      return sent.then(function (res) {
        if (res.status === 412 && knownRev !== undefined) throw new Error("storage-conflict");
        return davOk(res, "upload");
      });
    },
    getObject: function (key, opts) {
      return davReq("GET", davKey(key)).then(function (res) {
        if (res.status === 404) return null;
        davOk(res, "download");
        return bodyWithProgress(res, opts);
      });
    },
    deleteObject: function (key) { return davDelete(davKey(key), false); },
    // Every object key under `prefix` (folders walked one level at a
    // time: many servers refuse Depth: infinity).
    listPrefix: function (prefix) { return davList(prefix, false); },
    // VD-GC: getlastmodified (an object without one is never old).
    listInfo: function (prefix) { return davList(prefix, true); },
    getRevision: function (key) {
      return davReq("HEAD", davKey(key)).then(function (res) {
        if (res.status === 404) return null;
        davOk(res, "metadata");
        return davEtagOf(res) || "";
      });
    }
  };

  // Proves, on the real server and before anything is saved, every
  // promise the engine relies on. Rejects with a "dav-…" reason the
  // shell turns into one sentence (sync.err.dav-…).
  function davProbe(conf, pass) {
    var o = { conf: conf, pass: pass };
    var name = ".oros-probe-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    var abs = davUrl(conf, name);
    function req(method, headers, body, url) {
      return davReq(method, null, { abs: url || abs, conf: conf, pass: pass, headers: headers, body: body });
    }
    function fail(code) { throw new Error(code); }
    var etag;
    return req("PROPFIND", { "Depth": "0", "Content-Type": "application/xml; charset=utf-8" }, DAV_PROPFIND, conf.url + "/")
      .then(function (res) {
        if (res.status === 401 || res.status === 403) fail("dav-auth");
        if (res.status !== 207) fail("dav-notdav");
        return davMkcols(conf, pass, "").catch(function (e) {
          if (/^auth failed/.test(e.message)) fail("dav-auth");
          fail("dav-readonly");
        });
      })
      .then(function () { return req("PUT", { "If-None-Match": "*" }, "1"); })
      .then(function (res) {
        if (!res.ok) fail("dav-readonly");
        return req("PUT", { "If-None-Match": "*" }, "2");
      })
      .then(function (res) {
        if (res.status !== 412) fail("dav-conditions");
        return req("GET");
      })
      .then(function (res) {
        if (!res.ok) fail("dav-readonly");
        etag = davEtagOf(res);
        if (!etag) fail("dav-etag");
        if (/^W\//.test(etag)) fail("dav-conditions");
        return req("PUT", { "If-Match": '"oros-probe-wrong"' }, "3");
      })
      .then(function (res) {
        if (res.status !== 412) fail("dav-conditions");
        return req("PUT", { "If-Match": etag }, "4");
      })
      .then(function (res) {
        if (!res.ok) fail("dav-conditions");
        return req("HEAD");
      })
      .then(function (res) {
        var e2 = res.ok ? davEtagOf(res) : undefined;
        if (!e2) fail("dav-etag");
        // Two writes of the same size within one second: an ETag made
        // of the size and a whole-second time (some servers) stays the
        // same, and a stale device's If-Match would then still pass.
        if (e2 === etag) fail("dav-conditions");
        return req("PUT", { "If-Match": e2 }, "5");
      })
      .then(function (res) {
        if (!res.ok) fail("dav-conditions");
      })
      .catch(function (err) {
        var m = (err && err.message) || "";
        if (/^network error/.test(m)) throw new Error("dav-unreachable");
        if (/^auth failed/.test(m)) throw new Error("dav-auth");
        throw err;
      })
      .finally(function () {
        return req("DELETE").catch(function () {});
      });
  }

  var webdavProvider = {
    id:             "webdav",
    restore:        davRestore,
    isConnected:    function () { return !!(davConf && davPass); },
    connect:        function () { return Promise.reject(new Error("not-connected")); },   // see connectWebdav()
    handleRedirect: function () { return Promise.resolve(false); },
    disconnect:     davDisconnect,
    account:        davAccount,
    blobGet:        davBlobGet,
    blobRead:       function () { return davGetText(BLOB_NAME); },
    blobPut:        davBlobPut,
    backupCopy:     davBackupCopy,
    backupList:     davBackupList,
    backupGet:      davGetText,
    backupDelete:   function (name) { return davDelete(name, false); },
    wipeAll:        davWipeAll,
    revoke:         davRevoke,
    space:          davSpace,
    storage:        davStorage
  };

  // ---------- Provider choice ----------
  // One provider at a time, chosen on this device (never synced).
  // CLOUD_ID_KEY names the cloud this device last synced with: when
  // it changes (Dropbox → WebDAV, another WebDAV server), the Vault's
  // local picture of "the cloud" (manifest cache, revision, seed flag)
  // belongs to the OLD cloud. It is dropped, so the new cloud gets
  // this device's whole disk and nothing is read as a remote
  // deletion; the blob engine is marked dirty so the first sync
  // uploads everything even when nothing changed here.
  var PROVIDER_KEY = "oros-sync-provider";
  var CLOUD_ID_KEY = "oros-sync-cloud-id";
  var VAULT_CLOUD_KEYS = ["oros-vault-manifest", "oros-vault-rev", "oros-vault-absent-at",
                          "oros-vault-seeded", "oros-vault-dirs-seeded", "oros-vault-conflicts", "oros-vault-sent",
                          "oros-vault-churn", "oros-vault-lm-id"];   // SY-ROOM: the id makes the IndexedDB manifest count for nothing
  var PROVIDERS = { dropbox: dropboxProvider, webdav: webdavProvider };

  function pickProvider() {
    var id = null;
    try { id = localStorage.getItem(PROVIDER_KEY); } catch (e) {}
    return PROVIDERS[id] || dropboxProvider;
  }

  function useProvider(id) {
    provider = PROVIDERS[id] || dropboxProvider;
    try {
      if (provider === dropboxProvider) localStorage.removeItem(PROVIDER_KEY);
      else localStorage.setItem(PROVIDER_KEY, provider.id);
    } catch (e) {}
  }

  // Before W2 every device synced with Dropbox, so a device without
  // the key is on "dropbox" already.
  function noteCloud(id) {
    var prev = null;
    try { prev = localStorage.getItem(CLOUD_ID_KEY); } catch (e) {}
    if (prev === id || (prev === null && id === "dropbox")) {
      try { localStorage.setItem(CLOUD_ID_KEY, id); } catch (e) {}
      return false;
    }
    VAULT_CLOUD_KEYS.forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    try { localStorage.setItem(CLOUD_ID_KEY, id); } catch (e) {}
    // A43: another cloud's restore epoch means nothing here; this
    // cloud's data is merged at first contact, then its epoch counts.
    writeJson(RESTORE_EPOCH_KEY, { cloud: id, n: 0, adopt: 1 });
    return true;
  }

  function davCloudId(conf) { return "webdav:" + conf.user + "@" + conf.url + conf.dir; }

  // Storage facade for vault.js (orosSync.storage): engine gates
  // first, then the provider. Callers may pass bytes or a Blob.
  // ---------- TRANSFER-1 wave 4: orOS Transfer through Dropbox ----------
  // Names are "<id>/<part>": id 8-40 of [a-z0-9], part 1-40 of
  // [a-z0-9.-]. A temporary link (files/get_temporary_link) lasts 4 h;
  // a shared link (wave 5, sharing.write, for 12-96 h) lasts until the
  // files are removed. A folder's first 8 characters are a base-36 time
  // T: the folder is removed once T + 4 h 15 min has passed (T is
  // "expiry - 4 h", so the 4-hour rule of older builds keeps a longer
  // hold too). dropSweep below runs that on every open orOS, hourly.
  var DROP_ROOT = "/transfer";
  var DROP_SWEEP_MS = 4 * 3600000 + 15 * 60000;
  var DROP_SWEEP_KEY = "oros-transfer-sweep-at";
  // https://www.dropbox.com/scl/fi/<id>/<name>?rlkey=…&dl=0 → the same
  // file on dl.dropboxusercontent.com, which a browser may fetch.
  function dropDirect(u) {
    var m = /^https:\/\/(?:www\.)?dropbox\.com\/((?:scl\/fi|s)\/[A-Za-z0-9_\/.%-]+)(\?[^#\s]*)?$/.exec(String(u || ""));
    if (!m) return "";
    var q = new URLSearchParams(m[2] || ""), keep = new URLSearchParams();
    if (q.get("rlkey")) keep.set("rlkey", q.get("rlkey"));
    var qs = keep.toString();
    return "https://dl.dropboxusercontent.com/" + m[1] + (qs ? "?" + qs : "");
  }
  function dropPath(name) {
    name = String(name || "");
    if (!/^[a-z0-9]{8,40}(\/[a-z0-9.-]{1,40})?$/.test(name)) throw new Error("bad-name");
    return DROP_ROOT + "/" + name;
  }
  function dropReady() {
    if (provider.id !== "dropbox") return Promise.reject(new Error("not-dropbox"));
    return adapterEnsureConnected();
  }
  // SPACE-1: { used, total, free } bytes for the whole Dropbox account
  // (a team account: the team's shared space), null when Dropbox does
  // not say. Network and sign-in failures reject (errorKey maps them).
  function dropboxSpaceOf(j) {
    var al = j && j.allocation;
    var total = al && +al.allocated || 0;
    if (!total) return null;
    var used = al[".tag"] === "team" && +al.used >= 0 ? +al.used : (+j.used || 0);
    return { used: used, total: total, free: Math.max(0, total - used) };
  }
  function dropboxSpace() {
    return adapterEnsureConnected().then(ensureFreshToken).then(function (token) {
      return fetch(RPC_API + "users/get_space_usage", { method: "POST", headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" }, body: "null" });
    }).then(function (res) {
      if (res.status === 401) throw new Error("auth failed: 401");
      if (!res.ok) return null;
      return res.json().then(dropboxSpaceOf);
    }, function (err) {
      if (err instanceof TypeError) throw new Error("network error: " + (err.message || "unknown"));
      throw err;
    });
  }
  // Every entry under /transfer, following has_more (at most 200 pages).
  function dropPages(recursive) {
    var all = [];
    function page(res) {
      if (res.status === 409) return all;
      if (!res.ok) throw new Error("list failed: " + res.status);
      return res.json().then(function (j) {
        all = all.concat(j.entries || []);
        if (j.has_more && j.cursor && all.length < 200 * 2000) return rpc("files/list_folder/continue", { cursor: j.cursor }).then(page);
        return all;
      });
    }
    return dropReady().then(function () { return rpc("files/list_folder", { path: DROP_ROOT, recursive: !!recursive, limit: 2000 }); }).then(page);
  }
  var cloudDrop = {
    available: function () { return provider.id === "dropbox" && isConnected() && !suspended; },
    put: function (name, blob) {
      return dropReady().then(function () {
        var path = dropPath(name);
        if (!(blob instanceof Blob)) blob = new Blob([blob]);
        if (blob.size > SINGLE_SHOT_MAX) return adapterUploadSession(path, blob, undefined);
        return adapterUploadOnce(path, blob, undefined).then(function (res) {
          if (!res.ok) throw new Error(res.status === 507 ? "dropbox-full" : "upload failed: " + res.status);
          return true;
        });
      });
    },
    link: function (name) {
      return dropReady().then(function () { return rpc("files/get_temporary_link", { path: dropPath(name) }); }).then(function (res) {
        if (!res.ok) throw new Error("link failed: " + res.status);
        return res.json();
      }).then(function (j) {
        var u = j && typeof j.link === "string" ? j.link : "";
        if (!/^https:\/\/[a-z0-9.-]+\.dropboxusercontent\.com\//i.test(u)) throw new Error("link failed: shape");
        return u;
      });
    },
    // A shared link for 12-96 h (needs sharing.write). Errors: "dropbox-scope"
    // when this sign-in predates the permission (sign in again).
    share: function (name) {
      var path;
      return dropReady().then(function () { path = dropPath(name); return rpc("sharing/create_shared_link_with_settings", { path: path }); }).then(function (res) {
        if (res.ok) return res.json();
        return res.text().then(function (t) {
          var j = null;
          try { j = JSON.parse(t); } catch (e) { j = null; }
          var sum = String(j && j.error_summary || "");
          if (res.status === 401 && /missing_scope/.test(sum)) throw new Error("dropbox-scope");
          if (res.status === 409 && /shared_link_already_exists/.test(sum)) {
            var md = j.error && j.error.shared_link_already_exists && j.error.shared_link_already_exists.metadata;
            if (md && md.url) return md;
            return rpc("sharing/list_shared_links", { path: path, direct_only: true }).then(function (r2) {
              if (!r2.ok) throw new Error("share failed: " + r2.status);
              return r2.json().then(function (l) { return (l.links || [])[0] || {}; });
            });
          }
          throw new Error("share failed: " + res.status);
        });
      }).then(function (md) {
        var u = dropDirect(md && md.url);
        if (!u) throw new Error("share failed: shape");
        return u;
      });
    },
    remove: function (id) {
      return dropReady().then(function () { return rpc("files/delete_v2", { path: dropPath(id) }); }).then(function (res) {
        if (res.ok || res.status === 409) return true;
        throw new Error("delete failed: " + res.status);
      });
    },
    // [{ id }] for the folders under /transfer, every page (TR-UNL: links
    // kept until deleted can grow past one page; a sweep must see them all).
    list: function () {
      return dropPages(false).then(function (entries) {
        return entries.filter(function (e) { return e && e[".tag"] === "folder" && /^[a-z0-9]{8,40}$/.test(e.name || ""); })
          .map(function (e) { return { id: e.name }; });
      });
    },
    // TR-UNL Links: [{ id, bytes, at, done }] per folder under /transfer (the
    // sealed files' sizes added up, at = the oldest upload's time, done =
    // its sealed index is there, so the upload finished).
    details: function () {
      return dropPages(true).then(function (entries) {
        var by = {};
        entries.forEach(function (e) {
          var m = e && /^\/transfer\/([a-z0-9]{8,40})(\/[a-z0-9.-]{1,40})?$/.exec(String(e.path_lower || ""));
          if (!m) return;
          var x = by[m[1]] || (by[m[1]] = { id: m[1], bytes: 0, at: 0, done: false });
          if (e[".tag"] === "file") {
            if (m[2] === "/index") x.done = true;
            x.bytes += +e.size || 0;
            var t = Date.parse(e.server_modified || "") || 0;
            if (t && (!x.at || t < x.at)) x.at = t;
          }
        });
        return Object.keys(by).map(function (k) { return by[k]; });
      });
    },
    // Removes the folders whose time has passed (see DROP_SWEEP_MS).
    sweep: function (now) {
      now = now || Date.now();
      return cloudDrop.list().then(function (list) {
        var old = list.filter(function (x) { var t = parseInt(x.id.slice(0, 8), 36); return !(t > 0) || now - t > DROP_SWEEP_MS; });
        return old.reduce(function (q, x) { return q.then(function () { return cloudDrop.remove(x.id); }); }, Promise.resolve()).then(function () { return old.length; });
      });
    },
    direct: dropDirect,
    // { used, allocated } bytes, or null when Dropbox does not say.
    space: function () {
      return dropReady().then(ensureFreshToken).then(function (token) {
        return fetch(RPC_API + "users/get_space_usage", { method: "POST", headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" }, body: "null" });
      }).then(function (res) {
        if (!res.ok) return null;
        return res.json().then(function (j) {
          var a = j && j.allocation && (+j.allocation.allocated || 0);
          return a ? { used: +j.used || 0, allocated: a } : null;
        });
      }).catch(function () { return null; });
    }
  };

  // ---------- GATE-FILES F2: Claude's closed copy of files (orOS Gate) ----------
  // Sealed pieces under /gate/<gate id>/<32 hex> in the orOS app folder
  // (beside /vault and /transfer, never inside the vault; VD-GC never
  // looks here). Each piece gets a shared link (sharing.write) that the
  // relay fetches while a Claude call runs: ciphertext only.
  var GATE_ROOT = "/gate";
  function gatePath(name) {
    name = String(name || "");
    if (!/^[A-Za-z0-9_-]{22}(\/[0-9a-f]{32})?$/.test(name)) throw new Error("bad-name");
    return GATE_ROOT + "/" + name;
  }
  function gateDirect(u) {
    var m = /^https:\/\/(?:www\.)?dropbox\.com\/((?:scl\/fi|s)\/[A-Za-z0-9_\/.%-]+)(\?[^#\s]*)?$/.exec(String(u || ""));
    if (!m) return "";
    var q = new URLSearchParams(m[2] || ""), keep = new URLSearchParams();
    if (q.get("rlkey")) keep.set("rlkey", q.get("rlkey"));
    var qs = keep.toString();
    return "https://dl.dropboxusercontent.com/" + m[1] + (qs ? "?" + qs : "");
  }
  function gateErr(res, what) {
    return res.text().then(function (t) {
      var j = null;
      try { j = JSON.parse(t); } catch (e) { j = null; }
      var sum = String(j && j.error_summary || "");
      if (res.status === 401 && /missing_scope/.test(sum)) throw new Error("dropbox-scope");
      if (res.status === 507 || /insufficient_space/.test(sum)) throw new Error("dropbox-full");
      var e = new Error(what + " failed: " + res.status);
      e.summary = sum; e.body = j;
      throw e;
    });
  }
  var gateDrop = {
    available: function () { return provider.id === "dropbox" && isConnected() && !suspended; },
    // name = "<gid>/<32 hex>"; bytes ≤ 150 MB
    put: function (name, bytes) {
      return dropReady().then(function () {
        var path = gatePath(name);
        return adapterUploadOnce(path, bytes instanceof Blob ? bytes : new Blob([bytes]), undefined).then(function (res) {
          if (!res.ok) return gateErr(res, "upload");
          return true;
        });
      });
    },
    // → the piece's direct shared link (the same one again if it exists)
    share: function (name) {
      var path;
      return dropReady().then(function () { path = gatePath(name); return rpc("sharing/create_shared_link_with_settings", { path: path }); }).then(function (res) {
        if (res.ok) return res.json();
        return gateErr(res, "share").catch(function (e) {
          var j = e.body;
          if (!/shared_link_already_exists/.test(e.summary || "")) throw e;
          var md = j && j.error && j.error.shared_link_already_exists && j.error.shared_link_already_exists.metadata;
          if (md && md.url) return md;
          return rpc("sharing/list_shared_links", { path: path, direct_only: true }).then(function (r2) {
            if (!r2.ok) throw new Error("share failed: " + r2.status);
            return r2.json().then(function (l) { return (l.links || [])[0] || {}; });
          });
        });
      }).then(function (md) {
        var u = gateDirect(md && md.url);
        if (!u) throw new Error("share failed: shape");
        return u;
      });
    },
    // [{ name, size, at (ms) }] of one gate's pieces (all pages)
    list: function (gid) {
      var out = [];
      function page(res) {
        if (res.status === 409) return out;
        if (!res.ok) throw new Error("list failed: " + res.status);
        return res.json().then(function (j) {
          (j.entries || []).forEach(function (e) {
            if (e && e[".tag"] === "file" && /^[0-9a-f]{32}$/.test(e.name || "")) out.push({ name: e.name, size: +e.size || 0, at: Date.parse(e.server_modified || "") || 0 });
          });
          if (j.has_more && j.cursor) return rpc("files/list_folder/continue", { cursor: j.cursor }).then(page);
          return out;
        });
      }
      return dropReady().then(function () { return rpc("files/list_folder", { path: gatePath(gid), limit: 2000 }); }).then(page);
    },
    // one piece ("<gid>/<hex>") or the whole gate ("<gid>")
    remove: function (name) {
      return dropReady().then(function () { return rpc("files/delete_v2", { path: gatePath(name) }); }).then(function (res) {
        if (res.ok || res.status === 409) return true;
        throw new Error("delete failed: " + res.status);
      });
    },
    space: function () { return cloudDrop.space(); }
  };

  var storageAdapter = {
    putObject: function (key, blob, knownRev) {
      return adapterEnsureConnected().then(function () {
        if (!(blob instanceof Blob)) blob = new Blob([blob]);
        return provider.storage.putObject(key, blob, knownRev);
      });
    },
    getObject: function (key, opts) {
      return adapterEnsureConnected().then(function () { return provider.storage.getObject(key, opts); });
    },
    deleteObject: function (key) {
      return adapterEnsureConnected().then(function () { return provider.storage.deleteObject(key); });
    },
    listPrefix: function (prefix) {
      return adapterEnsureConnected().then(function () { return provider.storage.listPrefix(prefix); });
    },
    listInfo: function (prefix) {
      return adapterEnsureConnected().then(function () {
        if (typeof provider.storage.listInfo !== "function") throw new Error("clean-unsupported");
        return provider.storage.listInfo(prefix);
      });
    },
    getRevision: function (key) {
      return adapterEnsureConnected().then(function () { return provider.storage.getRevision(key); });
    }
  };

  // ---------- Vault crypto primitives (Wave 2) ----------
  // Same passphrase-derived key model as the main blob (deriveKey).
  // Object envelopes are RAW BINARY: salt(16) | iv(12) | ciphertext
  // — no base64 inflation on the wire. JSON envelopes (manifest)
  // reuse encryptBlob/decryptBlob.

  function sha256Hex(buf) {
    return crypto.subtle.digest("SHA-256", buf).then(function (d) {
      var bytes = new Uint8Array(d), s = "";
      for (var i = 0; i < bytes.length; i++) {
        s += ("0" + bytes[i].toString(16)).slice(-2);
      }
      return s;
    });
  }

  function encryptBytes(buf) {
    if (!passphrase) return Promise.reject(new Error("no-passphrase"));
    var salt = new Uint8Array(16); crypto.getRandomValues(salt);
    var iv   = new Uint8Array(12); crypto.getRandomValues(iv);
    // The raw envelope has no room for a round count: it stays at
    // PBKDF2_LEGACY (only legacy Vault objects use it).
    return deriveKey(salt, PBKDF2_LEGACY).then(function (key) {
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, buf);
    }).then(function (cipher) {
      var env = new Uint8Array(16 + 12 + cipher.byteLength);
      env.set(salt, 0);
      env.set(iv, 16);
      env.set(new Uint8Array(cipher), 28);
      return env.buffer;
    });
  }

  function decryptBytes(envBuf) {
    if (!passphrase) return Promise.reject(new Error("no-passphrase"));
    var env = new Uint8Array(envBuf);
    if (env.length < 28) return Promise.reject(new Error("bad vault envelope"));
    var salt = env.slice(0, 16);
    var iv   = env.slice(16, 28);
    var data = env.slice(28);
    return deriveKey(salt, PBKDF2_LEGACY).then(function (key) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, key, data);
    });
  }

  // ---------- Crypto (blob): AES-GCM + PBKDF2 ----------
  // A70: derived keys are cached. The passphrase is read
  // SYNCHRONOUSLY at the call (withPass below relies on that).
  var keyCache = {}, keyCacheSize = 0;
  function deriveKey(salt, rounds) {
    var pass = passphrase;
    var cacheId = pass + "\u0000" + rounds + "\u0000" + b64encode(salt);
    if (keyCache[cacheId]) return keyCache[cacheId];
    var material = new TextEncoder().encode(pass);
    var p = crypto.subtle.importKey("raw", material, "PBKDF2", false, ["deriveKey"])
      .then(function (key) {
        return crypto.subtle.deriveKey(
          { name: "PBKDF2", salt: salt, iterations: rounds, hash: "SHA-256" },
          key,
          { name: "AES-GCM", length: 256 },
          false,
          ["encrypt", "decrypt"]
        );
      });
    if (keyCacheSize >= 16) { keyCache = {}; keyCacheSize = 0; }
    keyCache[cacheId] = p;
    keyCacheSize++;
    p.catch(function () { if (keyCache[cacheId] === p) { delete keyCache[cacheId]; keyCacheSize--; } });
    return p;
  }

  // A70: one random salt per passphrase for this session's writes.
  // Safe with AES-GCM because every encryption draws a fresh 96-bit IV.
  var writeSalt = { pass: null, salt: null };
  function saltForWrite() {
    if (writeSalt.pass !== passphrase || !writeSalt.salt) {
      var salt = new Uint8Array(16); crypto.getRandomValues(salt);
      writeSalt = { pass: passphrase, salt: salt };
    }
    return writeSalt.salt;
  }

  // Rounds a stored blob was sealed with: absent = PBKDF2_LEGACY.
  function blobRounds(blob) {
    if (blob.iter === undefined) return PBKDF2_LEGACY;
    var n = blob.iter;
    if (typeof n !== "number" || n !== Math.floor(n) || n < PBKDF2_LEGACY || n > PBKDF2_MAX) {
      throw new Error("unsupported blob version");
    }
    return n;
  }

  // { iter, salt, iv, data } sealing obj with the passphrase (SOS-1:
  // shared by the blob and the SOS / reset signals).
  function encryptEnvelope(obj) {
    var salt = saltForWrite();
    var iv   = new Uint8Array(12); crypto.getRandomValues(iv);
    var plain = new TextEncoder().encode(JSON.stringify(obj));

    return deriveKey(salt, PBKDF2_ROUNDS).then(function (key) {
      return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, plain);
    })
      .then(function (cipher) {
        return {
          iter: PBKDF2_ROUNDS,                 // A70 (absent = PBKDF2_LEGACY)
          salt: b64encode(salt.buffer),
          iv:   b64encode(iv.buffer),
          data: b64encode(cipher)
        };
      });
  }

  // The object sealed in an envelope (rejects: wrong passphrase, bad
  // rounds, broken fields).
  function openEnvelope(env) {
    var rounds;
    try { rounds = blobRounds(env); } catch (e) { return Promise.reject(e); }
    var salt, iv, data;
    try {
      salt = b64decode(env.salt);
      iv   = b64decode(env.iv);
      data = b64decode(env.data);
    } catch (e) { return Promise.reject(new Error("bad envelope")); }
    return deriveKey(salt, rounds).then(function (key) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, key, data);
    }).then(function (plain) {
      return JSON.parse(new TextDecoder().decode(plain));
    });
  }

  function encryptBlob(payloadObj) {
    return encryptEnvelope(payloadObj).then(function (e) {
      var out = { ver: BLOB_VERSION, iter: e.iter, salt: e.salt, iv: e.iv, data: e.data };
      // SOS-1: a cloud started again after an SOS carries that SOS on,
      // so a device that missed it still erases itself (judgeCloud).
      var r = sosRecord();
      if (r) out.sig = r.sig;
      return JSON.stringify(out);
    });
  }

  function decryptBlob(blobText) {
    var blob = JSON.parse(blobText);
    if (!blob || blob.ver !== BLOB_VERSION) {
      return Promise.reject(new Error("unsupported blob version"));
    }
    return openEnvelope(blob)
    .then(function (payload) {
      // Check pwEpoch against local known epoch
      var cloudEpoch = (payload.meta && payload.meta.pwEpoch) || 0;
      var localEpoch = getWVEpoch();
      if (localEpoch > 0 && cloudEpoch > localEpoch) {
        console.warn("orOS sync: pwEpoch mismatch detected — passphrase changed elsewhere?");
      }
      return payload;
    });
  }

  // ---------- BK-E: encrypted backup files (Settings › Backups) ----------
  // Optional, off by default (Chris, 2026-10-31). A backup file sealed
  // with its own passphrase (at least 10 characters):
  //   { "format": "oros-backup", "v": 1, "enc": { it, s, iv, ct } }
  // AES-256-GCM; key = PBKDF2-SHA-256 of the passphrase with the
  // 16-byte salt `s` and `it` rounds (600 000 for new keys); `ct` is
  // the plain backup file's text (base64 fields). The shell derives the
  // key ONCE when the passphrase is set and keeps it non-extractable on
  // the device (IndexedDB oros-fs "backup-key"), so scheduled folder
  // backups never need the passphrase itself. One salt per key; every
  // file draws a fresh 96-bit IV. Plain backup files still import.
  var BACKUP_FORMAT = "oros-backup";
  var BACKUP_SEALED_RE = /^\s*\{\s*"format"\s*:\s*"oros-backup"/;

  // (pw, salt?, it?) → { key, s, it }. No salt = a new random one.
  function backupKey(pw, salt, it) {
    if (typeof pw !== "string" || !pw) return Promise.reject(new Error("backup-pass"));
    var rounds = it === undefined ? PBKDF2_ROUNDS : it;
    if (typeof rounds !== "number" || rounds !== Math.floor(rounds) ||
        rounds < PBKDF2_LEGACY || rounds > PBKDF2_MAX) {
      return Promise.reject(new Error("bad backup file"));
    }
    var s = salt;
    if (!s) { s = new Uint8Array(16); crypto.getRandomValues(s); }
    return crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"])
      .then(function (base) {
        return crypto.subtle.deriveKey(
          { name: "PBKDF2", salt: s, iterations: rounds, hash: "SHA-256" },
          base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      })
      .then(function (key) { return { key: key, s: b64encode(s), it: rounds }; });
  }

  // (text, { key, s, it }) → the sealed file's text.
  function sealBackup(text, k) {
    if (!k || !k.key || typeof k.s !== "string") return Promise.reject(new Error("backup-nokey"));
    var iv = new Uint8Array(12); crypto.getRandomValues(iv);
    return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, k.key, new TextEncoder().encode(String(text)))
      .then(function (ct) {
        return JSON.stringify({ format: BACKUP_FORMAT, v: 1,
          enc: { it: k.it, s: k.s, iv: b64encode(iv.buffer), ct: b64encode(ct) } });
      });
  }

  // The sealed part of a file's text, or null (a plain backup file).
  // Only text that starts like a sealed file is parsed.
  function backupSealed(text) {
    if (typeof text !== "string" || !BACKUP_SEALED_RE.test(text.slice(0, 64))) return null;
    var doc;
    try { doc = JSON.parse(text); } catch (e) { return null; }
    var e2 = doc && doc.format === BACKUP_FORMAT && doc.enc;
    if (!e2 || doc.v !== 1 || typeof e2.s !== "string" || typeof e2.iv !== "string" ||
        typeof e2.ct !== "string" || typeof e2.it !== "number") return null;
    return e2;
  }

  // (text, pw) → the plain backup text. A wrong passphrase (or a
  // changed file: GCM checks both) rejects with "backup-pass".
  function openBackup(text, pw) {
    var e = backupSealed(text);
    if (!e) return Promise.reject(new Error("bad backup file"));
    var salt, iv, ct;
    try { salt = b64decode(e.s); iv = b64decode(e.iv); ct = b64decode(e.ct); }
    catch (x) { return Promise.reject(new Error("bad backup file")); }
    if (salt.length < 8 || iv.length !== 12) return Promise.reject(new Error("bad backup file"));
    return backupKey(pw, salt, e.it).then(function (k) {
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: iv }, k.key, ct)
        .then(function (plain) { return new TextDecoder().decode(plain); },
              function () { throw new Error("backup-pass"); });
    });
  }

  // ---------- VD-KEY: re-wrapping the Vault Drive key ----------
  // Vault Drive content is encrypted with a random vault key; the
  // cloud keeps that key in /vault/key.json as { ver:1, wraps:[…] },
  // each wrap = the key sealed (encryptBlob) with ONE passphrase.
  // A passphrase change must therefore re-wrap this one small file —
  // before VD-KEY the Vault was sealed with the passphrase itself and
  // a change left it unreadable on every device.
  // Two steps around the blob re-encryption, so that no failure in
  // between can lock anybody out:
  //   begin  → wraps = [new, old]   (either passphrase opens the key)
  //   finish → wraps = [new]        (after the blob has landed)
  var VAULT_KEY_FILE = "key.json";

  // encryptBlob / decryptBlob read `passphrase` synchronously when
  // they are called — so a temporary swap around the CALL is enough.
  function withPass(pw, fn) {
    var prev = passphrase;
    passphrase = pw;
    try { return fn(); } finally { passphrase = prev; }
  }

  function vaultKeyDoc() {
    return storageAdapter.getRevision(VAULT_KEY_FILE).then(function (rev) {
      if (rev === null) return null;
      return storageAdapter.getObject(VAULT_KEY_FILE).then(function (buf) {
        if (!buf) return null;
        return { rev: rev, doc: JSON.parse(new TextDecoder().decode(buf)) };
      });
    });
  }

  // Resolves a finish() function. Rejects (and the passphrase change
  // is ABORTED with nothing changed) when the key file exists but
  // cannot be read or written — a silent skip here is exactly how
  // the Vault got locked out.
  function vaultRewrapBegin(oldPw, newPw) {
    var noop = function () { return Promise.resolve(); };
    return vaultKeyDoc().then(function (cur) {
      if (!cur) return noop;                              // no Vault yet
      var wraps = (cur.doc && Array.isArray(cur.doc.wraps)) ? cur.doc.wraps : [];
      function openAt(i) {
        if (i >= wraps.length) return Promise.resolve(null);
        return withPass(oldPw, function () { return decryptBlob(wraps[i]); })
          .then(function (o) { return (o && typeof o.k === "string") ? o : openAt(i + 1); },
                function () { return openAt(i + 1); });
      }
      return openAt(0).then(function (keyObj) {
        if (!keyObj) {
          // The key file is sealed with some OTHER passphrase: this
          // device could not open the Vault anyway. Nothing to carry.
          console.warn("orOS sync: vault key not opened by the old passphrase — left as is");
          return noop;
        }
        var payload = { k: keyObj.k };
        return Promise.all([
          withPass(newPw, function () { return encryptBlob(payload); }),
          withPass(oldPw, function () { return encryptBlob(payload); })
        ]).then(function (sealed) {
          return storageAdapter.putObject(VAULT_KEY_FILE,
            JSON.stringify({ ver: 1, wraps: [sealed[0], sealed[1]] }), cur.rev)
            .then(function () {
              return function finish() {
                return storageAdapter.getRevision(VAULT_KEY_FILE).then(function (rev2) {
                  if (rev2 === null) return null;
                  return storageAdapter.putObject(VAULT_KEY_FILE,
                    JSON.stringify({ ver: 1, wraps: [sealed[0]] }), rev2);
                }).catch(function (e) {
                  // Both wraps stay: still correct, the old passphrase
                  // simply keeps opening the vault key until a later change.
                  console.warn("orOS sync: vault key finish step skipped:", e && e.message);
                });
              };
            });
        });
      });
    }).catch(function (e) {
      throw new Error((e && e.message === "storage-conflict") ? "cloud-changed"
                                                              : "vault-key-rewrap-failed");
    });
  }

  // ---------- Trusted device vault (IndexedDB, non-extractable key) ----------
  // The device key is generated ONCE per device and stored in IndexedDB as a
  // CryptoKey object with extractable=false — the raw bytes can never be
  // read by JS. It can only be USED to seal/unseal the passphrase.
  // The sealed passphrase (iv + ciphertext, base64) lives in localStorage.

  function openVaultDb() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open("oros-vault", 1);
      req.onupgradeneeded = function () {
        req.result.createObjectStore("keys");
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror   = function () { reject(req.error); };
    });
  }

  function idbRequest(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror   = function () { reject(request.error); };
    });
  }

  function getDeviceKey(db) {
    return idbRequest(db.transaction("keys").objectStore("keys").get("device"))
      .then(function (existing) {
        if (existing) return existing;
        // First run on this device: generate + persist the non-extractable key
        return crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
          .then(function (key) {
            return idbRequest(db.transaction("keys", "readwrite")
              .objectStore("keys").put(key, "device"))
              .then(function () { return key; });
          });
      });
  }

  // Sensitive work (lock.js, "oros-strict"): the passphrase is never
  // kept on this device while it is on, whatever asks for it.
  function strictOn() {
    try {
      var r = JSON.parse(localStorage.getItem("oros-strict") || "null");
      return !!(r && r.v === 1 && (r.level === "on" || r.level === "hard"));
    } catch (e) { return false; }
  }

  function sealPassphrase(pass) {
    if (strictOn()) return clearVault();
    return openVaultDb()
      .then(getDeviceKey)
      .then(function (key) {
        var iv = new Uint8Array(12); crypto.getRandomValues(iv);
        var plain = new TextEncoder().encode(pass);
        return crypto.subtle.encrypt({ name: "AES-GCM", iv: iv }, key, plain)
          .then(function (sealed) {
            localStorage.setItem(VAULT_KEY, JSON.stringify({
              iv: b64encode(iv.buffer),
              data: b64encode(sealed)
            }));
          });
      });
  }

  function unsealPassphrase() {
    var raw = localStorage.getItem(VAULT_KEY);
    if (!raw) return Promise.resolve(null);
    var record;
    try { record = JSON.parse(raw); } catch (e) { return Promise.resolve(null); }

    return openVaultDb()
      .then(getDeviceKey)
      .then(function (key) {
        return crypto.subtle.decrypt(
          { name: "AES-GCM", iv: b64decode(record.iv) },
          key,
          b64decode(record.data)
        );
      })
      .then(function (plain) {
        return new TextDecoder().decode(plain);
      })
      .catch(function () {
        return null;   // wrong vault (e.g. cleared IDB) — treat as absent
      });
  }

  function clearVault() {
    localStorage.removeItem(VAULT_KEY);
    return openVaultDb().then(function (db) {
      return idbRequest(db.transaction("keys", "readwrite")
        .objectStore("keys").delete("device"));
    }).catch(function () { /* vault already gone — fine */ });
  }
  
  
  // ---------- Slices (v0.6 registry + proxies + v0.8 divergence guard) ----------

  function readJson(key) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  // Returns false when the write failed (SY-Q1: a full store).
  function writeJson(key, obj) {
    try { localStorage.setItem(key, JSON.stringify(obj)); return true; }
    catch (e) { return false; }
  }

  // SY-Q1 — set when a write the NEXT UPLOAD depends on could not be
  // saved: a mailbox copy (a parked cloud version, an unknown app's
  // data to relay) or a deferral flag. Uploading then would replace
  // the cloud's copy that this device failed to keep. Reset at the
  // start of every apply (each apply parks everything again);
  // checked by pushAttempt right before the upload.
  var storeFailed = false;
  // SP3 — STRICT variant, used ONLY by proxy set(): quota failures
  // must THROW. applyPayload runs set() inside try/catch and skips
  // baseline recording + the applied counter on failure, so a failed
  // write is honestly reported as "not applied". The silent variant
  // above did the opposite: recorded the remote hash as synced while
  // local storage kept older content → the NEXT pull misread local
  // as diverged (unpushed) and pushed the STALE local over the
  // cloud. Quota must never launder into remote data loss.
  function writeJsonStrict(key, obj) {
    localStorage.setItem(key, JSON.stringify(obj));
  }

  // SY-Z (2026-11-27) — THE MAILBOX IS STORED PACKED. The mailbox holds
  // every app this device never opened (relayed for the other devices)
  // and the cloud copies parked for closed apps; on a phone that is a
  // third or more of the one ~5 MB localStorage (R30). Chris's phone
  // filled up and sync stopped for good ("Sync needs you", 2026-11-27).
  // A mailbox over CARRY_PACK_AT characters is now written packed:
  // CARRY_PACKED + lzPack(JSON), lossless, about a quarter of the size.
  // A small one stays plain JSON. Readers take both forms; the parsed
  // text of the last packed value is kept in memory, so a read only
  // unpacks after a write. A write of the same content is skipped.
  // Code outside this file reads the mailbox only through
  // orosSync.carryPeek / carryDrop / carrySizes.
  var CARRY_PACKED = "\u0001Z1";
  var CARRY_PACK_AT = 32768;
  var carryMem = null;                      // { raw, json }: last value read or written

  // lzPack / lzUnpack: LZW over UTF-16 code units, written 15 bits per
  // character (code + 32, never a surrogate or a control character).
  // Codes: 0 = new character (8 bits follow), 1 = new character (16
  // bits follow), 2 = end, 3+ = dictionary. Both sides add, after each
  // token, previous token + first character of this one, then the new
  // character of a literal; the width is the bit length of the largest
  // code in use when the token is read, the same on both sides.
  function lzPack(s) {
    s = String(s);
    var n = s.length, single = new Map(), trie = new Map(), size = 3;
    var out = [], chunk = [], buf = 0, nb = 0;
    function put(v, w) {                    // most significant bit first; buf < 2^39
      buf = buf * Math.pow(2, w) + v;
      nb += w;
      while (nb >= 15) {
        nb -= 15;
        var m = Math.pow(2, nb), ch = Math.floor(buf / m);
        buf -= ch * m;
        chunk.push(ch + 32);
        if (chunk.length === 8192) { out.push(String.fromCharCode.apply(null, chunk)); chunk = []; }
      }
    }
    function width() { return 32 - Math.clz32(size - 1); }
    var i = 0, prev = -1;
    while (i < n) {
      var c = s.charCodeAt(i), code = single.get(c), k;
      if (code === undefined) {
        var w = width();
        if (c < 256) { put(0, w); put(c, 8); } else { put(1, w); put(c, 16); }
        i++;
        if (prev >= 0) { k = prev * 65536 + c; if (!trie.has(k)) trie.set(k, size); size++; }
        single.set(c, size); code = size++;
      } else {
        i++;
        while (i < n) {
          var nx = trie.get(code * 65536 + s.charCodeAt(i));
          if (nx === undefined) break;
          code = nx; i++;
        }
        put(code, width());
        if (prev >= 0) { k = prev * 65536 + c; if (!trie.has(k)) trie.set(k, size); size++; }
      }
      prev = code;
    }
    put(2, width());
    if (nb > 0) chunk.push(buf * Math.pow(2, 15 - nb) + 32);
    out.push(String.fromCharCode.apply(null, chunk));
    return out.join("");
  }
  function lzUnpack(z) {
    z = String(z);
    var pos = 0, buf = 0, nb = 0, dict = [null, null, null], parts = [], prev = null;
    function get(w) {
      var v = 0;
      while (w-- > 0) {
        if (nb === 0) {
          if (pos >= z.length) throw new Error("lz-short");
          buf = z.charCodeAt(pos++) - 32;
          if (buf < 0 || buf > 32767) throw new Error("lz-char");
          nb = 15;
        }
        nb--;
        v = (v << 1) | ((buf >>> nb) & 1);
      }
      return v;
    }
    for (;;) {
      var code = get(32 - Math.clz32(dict.length - 1)), str;
      if (code === 2) break;
      if (code < 2) {
        str = String.fromCharCode(get(code === 0 ? 8 : 16));
        if (prev !== null) dict.push(prev + str);
        dict.push(str);
      } else {
        str = dict[code];
        if (str === undefined || str === null) throw new Error("lz-code");
        if (prev !== null) dict.push(prev + str.charAt(0));
      }
      parts.push(str);
      prev = str;
    }
    return parts.join("");
  }
  // The JSON text of a stored mailbox value (plain or packed).
  function carryText(raw) {
    if (!raw) return null;
    if (carryMem && carryMem.raw === raw) return carryMem.json;
    var json = raw.indexOf(CARRY_PACKED) === 0 ? lzUnpack(raw.slice(CARRY_PACKED.length)) : raw;
    carryMem = { raw: raw, json: json };
    return json;
  }
  function readCarry() {
    try { return JSON.parse(carryText(localStorage.getItem(CARRY_KEY))); }
    catch (e) { return null; }
  }
  // → false when the store refused it (the caller decides what that means).
  function storeCarry(obj) {
    try {
      if (!(obj && Object.keys(obj).length > 0)) {
        localStorage.removeItem(CARRY_KEY);
        carryMem = null;
        return true;
      }
      var json = JSON.stringify(obj);
      var cur = null;
      try { cur = localStorage.getItem(CARRY_KEY); } catch (e) { cur = null; }
      if (cur && carryMem && carryMem.raw === cur && carryMem.json === json) return true;   // unchanged
      var raw = json.length > CARRY_PACK_AT ? CARRY_PACKED + lzPack(json) : json;
      try { localStorage.setItem(CARRY_KEY, raw); }
      catch (e) {
        if (!freeDeviceCaches()) return false;
        localStorage.setItem(CARRY_KEY, raw);
      }
      carryMem = { raw: raw, json: json };
      return true;
    } catch (e) { return false; }
  }
  function writeCarry(obj) {
    if (!storeCarry(obj)) storeFailed = true;   // SY-Q1
  }
  // SY-Z: the first boot of this version packs a big plain mailbox, so
  // the room comes back before the first sync of the session.
  function packCarryNow() {
    try {
      var raw = localStorage.getItem(CARRY_KEY);
      if (!raw || raw.indexOf(CARRY_PACKED) === 0 || raw.length <= CARRY_PACK_AT) return;
      var obj = JSON.parse(raw);
      if (obj && typeof obj === "object") { carryMem = null; storeCarry(obj); }
    } catch (e) {}
  }
  // SY-Z: device-local copies of things on the internet, made again on
  // their next use. When a write sync needs is refused, they go first.
  // → true when something was removed.
  var DEVICE_CACHE_KEYS = ["oros-podcasts-top", "oros-music-lyrics", "oros-cal-days"];   // SY-ROOM: + Calendar's weekly copy of days.json
  var DEVICE_CACHE_PREFIXES = ["oros-radio-cache:"];
  function freeDeviceCaches() {
    var gone = 0;
    try {
      var keys = [];
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (k === null) continue;
        if (DEVICE_CACHE_KEYS.indexOf(k) !== -1 ||
            DEVICE_CACHE_PREFIXES.some(function (p) { return k.indexOf(p) === 0; })) keys.push(k);
      }
      keys.forEach(function (k) { try { localStorage.removeItem(k); gone++; } catch (e) {} });
    } catch (e) {}
    return gone > 0;
  }

  // SY-D3 — tiny persisted name sets.
  function flagHas(key, name) {
    var o = readJson(key);
    return !!(o && o[name]);
  }
  function flagSet(key, name, on) {
    var o = readJson(key) || {};
    if (!!o[name] === !!on) return;
    if (on) o[name] = 1; else delete o[name];
    if (Object.keys(o).length > 0) {
      if (!writeJson(key, o)) storeFailed = true;           // SY-Q1
    }
    else { try { localStorage.removeItem(key); } catch (e) {} }
  }
  function isDeferred(name) { return flagHas(DEFER_KEY, name); }
  var mergeBroken = {};         // SY-D6: name -> { at, msg } while that slice's merge function throws
  // MERGE-NOTE (Σ4, improvement study wave A, 2026-12-26; Bible A69a):
  // a slice whose merge throws stops syncing (SY-D6 keeps both copies),
  // and until now said so only in the console. Now the person hears it:
  // brokenMerges() → [{ name, at, msg }], and onMergeBroken(fn(list))
  // is told each time an app joins the list (the shell turns it into
  // one notice a day that opens Settings › Sync, which lists them).
  var mergeListeners = [];
  function brokenMerges() {
    return Object.keys(mergeBroken).sort().map(function (n) {
      var b = mergeBroken[n] || {};
      return { name: n, at: +b.at || 0, msg: String(b.msg || "") };
    });
  }
  function noteMergeBroken(name, e) {
    var was = !!mergeBroken[name];
    var msg = "";
    try { msg = String((e && (e.message || e.name)) || e || "").slice(0, 200); } catch (e2) {}
    mergeBroken[name] = { at: was && mergeBroken[name].at ? mergeBroken[name].at : Date.now(), msg: msg };
    if (was) return;
    var list = brokenMerges();
    mergeListeners.forEach(function (fn) { try { fn(list.slice()); } catch (e3) {} });
  }
  function deferredNames() { return Object.keys(readJson(DEFER_KEY) || {}); }

  // SY-AD (5.96.00): another part of orOS (the Assistant, orOS Gate)
  // wrote an app's data while that app was never opened on this
  // device, so its slice was never registered here and the change
  // stayed on this device (Chris 08/11: «Οι τίτλοι του εκδοτικού δεν
  // συγχρόνισαν;»). adoptKey registers the closed-app proxy for that
  // key, as the app's first opening would, and marks sync pending. A
  // new proxy has no baseline, so it counts as diverged: the cloud's
  // copy is parked, not applied over this work, and the app merges both
  // when it opens (v0.8.1).
  var ADOPT_NAMES = { "oros-montage": "montage" };
  function sliceNameOfKey(storageKey) {
    var k = String(storageKey || "");
    if (ADOPT_NAMES[k]) return ADOPT_NAMES[k];
    var m = /^oros-([a-z]{2,30})-data$/.exec(k);
    return m ? m[1] : "";
  }
  // onlyNew: do nothing for a slice already known here (boot check).
  function adoptKey(storageKey, onlyNew) {
    var name = sliceNameOfKey(storageKey);
    if (!name || RETIRED_SLICES[name]) return false;
    if (slices[name] && onlyNew) return false;
    if (!slices[name]) {
      var reg = readJson(SLICES_KEY) || {};
      if (reg[name] !== undefined && reg[name] !== storageKey) return false;   // another key: not ours to guess
      persistSliceEntry(name, storageKey);
      slices[name] = makeProxySlice(storageKey);
    }
    markDirty();
    return true;
  }
  // SY-CA (2026-11-28): an app never opened on this device keeps the
  // cloud's copy of its data in the mailbox (carry), not under its own
  // key, so a reader of the key (orOS Gate, the Assistant, search) saw
  // nothing: Chris's PC orOS answered Gate with 0 issued invoices while
  // its mailbox held all 52 (recorded on 11-18 from another device).
  // carryAdopt moves that copy to the app's key, as the app's first
  // opening with no data here would (mergeless restore), and keeps the
  // slice as a closed-app proxy from then on. The copy is what the
  // cloud last gave, so its baseline is recorded: the slice is clean,
  // later cloud changes apply as for any closed app, nothing is pushed.
  // Only for a slice unknown here, with no local data under the key;
  // the mailbox entry is consumed only after the key was written.
  // → true when the data was moved.
  function carryAdopt(storageKey) {
    var name = sliceNameOfKey(storageKey);
    if (!name || RETIRED_SLICES[name] || slices[name]) return false;
    var reg = readJson(SLICES_KEY) || {};
    if (reg[name] !== undefined) return false;          // known here: not a stranger's mailbox entry
    var have = null;
    try { have = localStorage.getItem(storageKey); } catch (e) { return false; }
    if (have !== null) return false;                    // data here: adoptKey's case, never overwritten
    var carry = readCarry();
    if (!carry || carry[name] === undefined || carry[name] === null) return false;
    var data = carry[name], str = JSON.stringify(data);
    try { writeJsonStrict(storageKey, data); }
    catch (e) {
      if (!freeDeviceCaches()) return false;            // full store: the mailbox keeps it
      try { writeJsonStrict(storageKey, data); } catch (e2) { return false; }
    }
    persistSliceEntry(name, storageKey);
    slices[name] = makeProxySlice(storageKey);
    recordBaseline(name, str);
    delete carry[name];
    writeCarry(carry);
    return true;
  }
  function persistSliceEntry(name, storageKey) {
    var reg = readJson(SLICES_KEY) || {};
    reg[name] = storageKey;
    writeJson(SLICES_KEY, reg);
  }

  // ---------- v0.8: per-slice baselines ----------
  // Baseline = content hash of a slice AS LAST SUCCESSFULLY SYNCED
  // (recorded on clean apply AND on push). A mergeless slice whose
  // local hash differs from its baseline carries UNSYNCED local
  // work → the divergence guard refuses to let a remote blob
  // overwrite it.
  // Bootstrap: a MISSING baseline counts as clean. Pre-v0.8 devices
  // were pure LWW — their state at upgrade time is by definition
  // "what the cloud last gave them" — so the first guarded pull
  // behaves exactly like the old engine, then baselines start
  // accumulating from the first push/apply.
  function hashString(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) {
      h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;   // djb2 — fast, deterministic
    }
    return h.toString(36);
  }

  // SY-Q1: baselines that could not be saved (full store) stay valid
  // in memory for the rest of the session, and are written with the
  // next baseline write that succeeds.
  var baselinePending = {};
  function readBaselines() {
    var bl = readJson(BASELINES_KEY) || {};
    Object.keys(baselinePending).forEach(function (n) { bl[n] = baselinePending[n]; });
    return bl;
  }
  
    // v0.8.1: does a baseline EXIST for this slice? Distinct from
  // "baseline matches": a MISSING baseline means we don't KNOW what
  // the cloud last saw — bootstrap territory. Combined with an armed
  // dirty flag, that is exactly the reported offline-loss blind
  // spot: a device upgraded mid-session carries unpushed offline
  // edits with NO baseline yet. Such a local is NOT clean.
    function baselineExists(name) {
    var bl = readBaselines();
    var b = bl[name];
    return !(b === undefined || b === null);
  }

  function recordBaseline(name, str) {
    var bl = readBaselines();
    bl[name] = hashString(str);
    if (writeJson(BASELINES_KEY, bl)) baselinePending = {};
    else baselinePending[name] = bl[name];
    noteSyncedSize(name, String(str).length);   // SY-HOLD
  }

  function baselineMatches(name, localStr) {
    var bl = readBaselines();
    var b = bl[name];
    // Missing = clean ONLY for legacy callers. Since v0.8.1,
    // applySlice ORs in baselineExists() FIRST — a missing baseline
    // counts as DIVERGED there — so this branch can never weaken
    // the divergence guard.
    if (b === undefined || b === null) return true;
    return b === hashString(localStr);
  }

  // Park a remote snapshot for a KNOWN slice we refused to apply.
  // It is NOT forwarded in the payload (the payload entry for a
  // known slice comes from slice.get() — local state is what we're
  // pushing as the new truth). The parked copy survives in the
  // mailbox until the app opens LIVE and its mergeFn unions both
  // sides' work at registerSlice-flush. CollectPayload never drops
  // parked entries for known slices — divergence lifelines.
  function parkRemote(name, remoteData) {
    var carry = readCarry() || {};
    // A freshly downloaded remote is by construction the newest
    // cloud truth this device has seen — unconditional overwrite.
    carry[name] = remoteData;
    writeCarry(carry);
  }

  // ---------- SY-HOLD: an app that could not read its data ----------
  // (2026-12-05) Most apps load their data inside a try/catch: when
  // the stored copy cannot be read, the catch copies it to
  // "<key>-broken" (the rescue copy), resets the app to its first-run
  // data and writes that over the key. When a helper script of such
  // an app does not load (an update swapped files under a running
  // orOS), the load throws on data that is fine, the reset is
  // written, the engine sees local work newer than its baseline and
  // pushes it, and every device with that app closed adopts it.
  // The engine now HOLDS such a slice instead of uploading it:
  //   · a new or changed "<key>-broken" copy (one this device has not
  //     seen before), or
  //   · content that fell to under a quarter of what was last synced
  //     (at least HOLD_MIN_CHARS) when the app comes up (registration)
  //     or while it is closed (proxy); edits inside an open app are
  //     the person's own and never count.
  // A held slice is not applied from the cloud (the cloud copy is
  // parked in the mailbox), the upload relays that parked cloud copy
  // instead of local (an omitted slice only when the cloud has none),
  // no baseline is recorded for it, and its mailbox entry is not
  // flushed into the app. Nothing is deleted on either side: the
  // rescue copy stays, local stays, the cloud stays. The person
  // decides in Settings › Sync (releaseHeld): "cloud" puts the cloud
  // copy back on this device, "device" uploads what this device holds.
  var holdListeners = [];
  var holdApplying = false;     // importData: the person's own file is not held back
  // SY-IMP (2026-12-07) — AN IMPORTED FILE IS THE PERSON'S OWN WORK.
  // Chris imported his rescued calendar with Calendar closed: the
  // closed-app proxy took the file wholesale (what the app held since
  // was replaced) and the engine recorded it as the synced baseline,
  // so the next sync (pull first) took the older cloud copy for the
  // newer one and put it back. Now, while an import is applied:
  //   · a closed app that merges when open (MERGE_REG_KEY) keeps its
  //     data; the file waits in IMPORT_KEY (never touched by a pull)
  //     and the app's own merge joins it when it opens here;
  //   · no baseline is recorded for what the import changed, so the
  //     next sync uploads it instead of undoing it.
  var importApplying = false;
  function readImports() {
    try { var v = JSON.parse(localStorage.getItem(IMPORT_KEY) || "null"); return (v && typeof v === "object") ? v : {}; }
    catch (e) { return {}; }
  }
  function writeImports(v) {
    if (!Object.keys(v).length) { try { localStorage.removeItem(IMPORT_KEY); } catch (e) {} return; }
    localStorage.setItem(IMPORT_KEY, JSON.stringify(v));   // throws on a full store: the import then fails loudly
  }
  function readHeld() { return readJson(HELD_KEY) || {}; }
  function isHeld(name) { return name !== "shell" && !!readHeld()[name]; }
  function noteSyncedSize(name, n) {
    var sz = readJson(SIZES_KEY) || {};
    if (sz[name] === n) return;
    sz[name] = n;
    writeJson(SIZES_KEY, sz);
  }
  function rescueKeyOf(name) {
    var s = slices[name];
    var k = (s && s.storageKey) || (readJson(SLICES_KEY) || {})[name];
    return k ? String(k) + "-broken" : "";
  }
  function rescueHash(name) {
    var rk = rescueKeyOf(name);
    if (!rk) return null;
    var raw = null;
    try { raw = localStorage.getItem(rk); } catch (e) { raw = null; }
    return raw === null ? null : (raw.length.toString(36) + "." + hashString(raw));
  }
  // First run of this engine on a device: every rescue copy that is
  // already there is old news (written before this guard existed).
  function seedRescueSeen() {
    if (readJson(RESCUE_SEEN_KEY)) return;
    var seen = {};
    Object.keys(readJson(SLICES_KEY) || {}).forEach(function (name) {
      var h = rescueHash(name);
      if (h) seen[name] = h;
    });
    seen[" v"] = 1;               // marks the map as started, even with no copies
    writeJson(RESCUE_SEEN_KEY, seen);
  }
  function markRescueSeen(name) {
    var seen = readJson(RESCUE_SEEN_KEY) || { " v": 1 };
    var h = rescueHash(name);
    if (h) seen[name] = h; else delete seen[name];
    writeJson(RESCUE_SEEN_KEY, seen);
  }
  // → "" (fine) | "rescue" | "fell". localStr: the slice's local JSON
  // when the caller has it; shrink: judge a fall (registration, proxy).
  function holdReason(name, localStr, shrink) {
    if (name === "shell" || !slices[name]) return "";
    var h = rescueHash(name);
    if (h) {
      var seen = readJson(RESCUE_SEEN_KEY) || {};
      if (seen[name] !== h) return "rescue";
    }
    if (shrink && localStr !== undefined && localStr !== null && localStr !== "null" && baselineExists(name)) {
      var was = (readJson(SIZES_KEY) || {})[name];
      if (typeof was === "number" && was >= HOLD_MIN_CHARS && localStr.length * 4 < was) return "fell";
    }
    return "";
  }
  function holdSlice(name, why, localStr) {
    var held = readHeld();
    if (held[name]) return false;
    held[name] = {
      why: why,
      at: Date.now(),
      was: (readJson(SIZES_KEY) || {})[name] || 0,
      now: localStr ? localStr.length : 0
    };
    if (!writeJson(HELD_KEY, held)) storeFailed = true;
    if (why === "rescue") markRescueSeen(name);
    try { console.warn("[orOS sync] SY-HOLD: \"" + name + "\" is held (" + why + "): this device's copy is not uploaded until the person decides"); } catch (e) {}
    var list = heldList();
    holdListeners.forEach(function (fn) { try { fn(list.slice()); } catch (e) {} });
    return true;
  }
  function unhold(name) {
    var held = readHeld();
    if (!held[name]) return;
    delete held[name];
    if (Object.keys(held).length) writeJson(HELD_KEY, held);
    else { try { localStorage.removeItem(HELD_KEY); } catch (e) {} }
  }
  // Check one slice; → true when it is held (newly or already).
  function checkHold(name, localStr, shrink) {
    if (name === "shell" || !slices[name]) return false;
    if (isHeld(name)) return true;
    var why = holdReason(name, localStr, shrink);
    return why ? holdSlice(name, why, localStr) : false;
  }
  // Before an upload: every slice. → names newly held.
  function checkAllHolds() {
    var fresh = [];
    Object.keys(slices).forEach(function (name) {
      if (name === "shell" || isHeld(name)) return;
      var s = slices[name], str;
      if (!s.live && s.storageKey) {
        // The stored text: its length is all a fall is judged on, and
        // reading it costs no parse (this runs before every upload).
        try { str = localStorage.getItem(s.storageKey); } catch (e) { str = undefined; }
        if (str === null) str = "null";
      }
      if (checkHold(name, str, !s.live)) fresh.push(name);
    });
    return fresh;
  }
  // → [{ name, why, at, was, now, cloud }] (cloud: a cloud copy is parked here)
  function heldList() {
    var held = readHeld(), carry = readCarry() || {};
    return Object.keys(held).sort().map(function (name) {
      var h = held[name] || {};
      return { name: name, why: h.why || "", at: h.at || 0, was: h.was || 0, now: h.now || 0,
               cloud: carry[name] !== undefined && carry[name] !== null };
    });
  }
  // The person's choice for a held slice.
  //   "cloud":  the parked cloud copy replaces this device's copy (the
  //             app's setter, or its key when the setter throws: an
  //             app that cannot load gets it at its next opening).
  //   "device": this device's copy goes up as it is.
  // → { ok, reopen? } ; ok false with reason "not-held" | "no-cloud-copy" | "store".
  function releaseHeld(name, choice) {
    if (!isHeld(name) || !slices[name]) return { ok: false, reason: "not-held" };
    var s = slices[name];
    var carry = readCarry() || {};
    if (choice === "cloud") {
      var data = carry[name];
      if (data === undefined || data === null) return { ok: false, reason: "no-cloud-copy" };
      var reopen = false;
      try { setFreeing(name, JSON.parse(JSON.stringify(data)), { merged: false, restored: true }); }
      catch (e) {
        var key = s.storageKey || (readJson(SLICES_KEY) || {})[name];
        if (!key) return { ok: false, reason: "store" };
        try { writeJsonStrict(key, data); } catch (e2) { return { ok: false, reason: "store" }; }
        reopen = !!s.live;
      }
      var stored;
      try { var v = reopen ? data : s.get(); stored = (v === null || v === undefined) ? "null" : JSON.stringify(v); }
      catch (e) { stored = JSON.stringify(data); }
      recordBaseline(name, stored);
      delete carry[name];
      writeCarry(carry);
      flagSet(DEFER_KEY, name, false);
      markRescueSeen(name);
      unhold(name);
      if (stored !== JSON.stringify(data)) markDirty();
      return { ok: true, reopen: reopen };
    }
    if (choice === "device") {
      var cur;
      try { var lv = s.get(); cur = (lv === null || lv === undefined) ? "null" : JSON.stringify(lv); }
      catch (e) { cur = "null"; }
      noteSyncedSize(name, cur.length);     // a fall the person accepted is not judged again
      markRescueSeen(name);
      if (carry[name] !== undefined) { delete carry[name]; writeCarry(carry); }
      flagSet(DEFER_KEY, name, false);
      unhold(name);
      markDirty();
      return { ok: true };
    }
    return { ok: false, reason: "choice" };
  }

  // Boot-time: for every persisted registration without a live slice,
  // install a lightweight proxy that reads/writes the app's localStorage
  // directly. Result: app slices travel in pushes/pulls EVEN WHEN THE
  // APP IS CLOSED (root cause of the v0.5 sync loss).
  // NOTE: proxies have NO mergeFn (app code cannot run) → guarded LWW
  // while the app is closed (v0.8): remote applies only onto CLEAN
  // locals; a diverged proxy holds its ground, parks the remote and
  // pushes itself. Merge resumes on the next live registration.
  function hydratePersistedSlices() {
    var reg = readJson(SLICES_KEY) || {};
    Object.keys(reg).forEach(function (name) {
      if (RETIRED_SLICES[name]) return;  // SY-R: purged below
      if (slices[name]) return;          // live registration always wins
      slices[name] = makeProxySlice(reg[name]);
    });
  }

  // The closed-app form of a slice: its localStorage key, read and
  // written directly, no merge function.
  function makeProxySlice(storageKey) {
    return {
      live: false,
      storageKey: storageKey,                // SY-HOLD: its rescue copy is "<key>-broken"
      get: function () { return readJson(storageKey); },
      set: function (data) { writeJsonStrict(storageKey, data); },
      merge: null
    };
  }

  // SY-D5 — A LIVE REGISTRATION ENDS WITH ITS APP. An app registers
  // its slice with functions that live in its iframe. When the app
  // was closed (or another one opened in the same frame) the engine
  // kept calling those functions for the rest of the session: code of
  // a document that no longer exists, reading its last in-memory
  // state instead of what is stored, and painting into nothing. Such
  // a slice was also "live" for ever, so the closed-app conflict rule
  // (SY-D3) never applied to it.
  // The registration remembers which document the app frame showed
  // when a FOREIGN-realm getter arrived; once the frame shows another
  // document, the slice goes back to its stored form (the same proxy
  // a fresh boot would create). Shell-realm registrations (pet,
  // shell, notifications, the shell's own proxies) are never touched.
  // Multitasking groundwork (M1): the shell may show more than one app
  // frame; window.__orosAppDocs() lists the documents of every LIVE app
  // frame (shown or hidden; a closed frame is not in it). Without the
  // shell's helper, the single #app-frame as before.
  function appFrameDocs() {
    try {
      if (typeof window.__orosAppDocs === "function") return window.__orosAppDocs() || [];
    } catch (e) { return []; }
    try {
      var fr = document.getElementById("app-frame");
      var d = fr ? (fr.contentDocument || null) : null;
      return d ? [d] : [];
    } catch (e2) { return []; }
  }
  // The live frame document a foreign-realm getter belongs to: the one
  // whose window made the function. Falls back to the first frame (the
  // only one while multitasking is off).
  function ownerDocOf(fn) {
    var docs = appFrameDocs();
    for (var i = 0; i < docs.length; i++) {
      try {
        var w = docs[i].defaultView;
        if (w && w.Function && fn instanceof w.Function) return docs[i];
      } catch (e) {}
    }
    return docs[0] || null;
  }
  function reapClosedApps() {
    var live = appFrameDocs();
    Object.keys(slices).forEach(function (name) {
      var s = slices[name];
      if (!s || !s.live || !s.ownerDoc || !s.storageKey) return;
      if (live.indexOf(s.ownerDoc) !== -1) return;
      slices[name] = makeProxySlice(s.storageKey);
    });
  }

  // SY-SW — A SECOND WINDOW NEVER ERASES AN APP'S WORK (2026-11-04).
  // Apps keep their data in memory and write it whole on each save. Two
  // windows of one app on one device (orOS next to a single app, two
  // tabs, a background frame) each held their own copy, so the older
  // one's next save wrote over what the other had just saved; with no
  // sync in between it was gone (Chris 2026-11-03: a contact; the same
  // in Notes and nearly every app). For every LIVE slice registered
  // from an app frame with a storage key and a merge function, the
  // frame's own localStorage.setItem is wrapped for that key: it knows
  // the stored text the frame last wrote (or found at registration).
  // When storage holds something else at the next write, another
  // window (or the shell: phone, CRM, Assistant) wrote in between; the
  // write then stores merge(this write, the stored copy) instead, and
  // the app takes the merged data through its own setter right after,
  // so its memory and screen catch up. Reads are never wrapped (a sync
  // getter reading storage is not the app seeing it). A merge that
  // throws, or text that is not JSON, writes exactly what the app
  // asked (the old behaviour). Storage-shaped data is merge input
  // already: the closed-app proxy stores cloud data raw the same way.
  // A deletion made without a tombstone can come back in this
  // two-window case, as it does between devices; nothing is lost.
  function guardFrameStorage(name, ownerDoc, storageKey, getter) {
    var w = null;
    try { w = ownerDoc && ownerDoc.defaultView; } catch (e) { w = null; }
    if (!w || w === window || !storageKey) return;
    // Only the window that made the getter (ownerDocOf may fall back
    // to the first frame).
    try { if (!(w.Function && getter instanceof w.Function)) return; } catch (e) { return; }
    var ls, proto;
    try { ls = w.localStorage; proto = w.Storage && w.Storage.prototype; } catch (e) { return; }
    if (!ls || !proto) return;
    var g = w.__orosSw;
    if (!g) {
      var origSet = proto.setItem, origGet = proto.getItem;
      g = { keys: {}, seen: {}, origSet: origSet, origGet: origGet };
      try {
        Object.defineProperty(w, "__orosSw", { value: g, configurable: true });
        proto.setItem = function (k, v) {
          if (this !== ls || !Object.prototype.hasOwnProperty.call(g.keys, k)) {
            return origSet.apply(this, arguments);
          }
          return swWrite(g, ls, String(k), String(v));
        };
      } catch (e) { return; }
    }
    g.keys[storageKey] = name;
    try { g.seen[storageKey] = g.origGet.call(ls, storageKey); } catch (e) { g.seen[storageKey] = null; }
  }
  function swWrite(g, ls, key, text) {
    var name = g.keys[key];
    var cur = null;
    try { cur = g.origGet.call(ls, key); } catch (e) { cur = null; }
    var seen = g.seen[key];
    var s = slices[name];
    var out = text, merged = null;
    if (cur !== null && cur !== seen && cur !== text && s && s.live && s.merge && s.storageKey === key) {
      try {
        merged = s.merge(JSON.parse(text), JSON.parse(cur));
        if (merged !== null && typeof merged === "object") out = JSON.stringify(merged);
        else merged = null;
      } catch (e) {
        merged = null;
        try { console.warn("[orOS sync] SY-SW: merge failed for \"" + name + "\", stored as the app wrote it:", e); } catch (e2) {}
      }
    }
    g.origSet.call(ls, key, out);          // throws (storage full) exactly like the app's own call
    g.seen[key] = out;
    if (merged && out !== text) {
      // The app's memory still holds its own version: hand it the
      // merged one (its setter stores it in its own shape).
      setTimeout(function () {
        var live = slices[name];
        if (!live || live.set !== s.set) return;
        try { s.set(JSON.parse(out), { merged: true }); } catch (e) {}
      }, 0);
    }
  }

  function registerSlice(name, getter, setter, storageKey, mergeFn) {
    if (RETIRED_SLICES[name]) {
      // A cached older shell.js may still try. Not an error.
      console.warn("[orOS sync] retired slice ignored: " + name);
      return;
    }
    // SY-D5: a getter from another realm = registered by the app in
    // the frame; remember that document (see reapClosedApps).
    var ownerDoc = null;
    try { if (!(getter instanceof Function)) ownerDoc = ownerDocOf(getter); } catch (eOwn) {}
    slices[name] = {
      get: getter,
      set: setter,
      live: true,
      merge: (typeof mergeFn === "function") ? mergeFn : null,
      ownerDoc: ownerDoc,
      storageKey: storageKey || null
    };

    if (storageKey) persistSliceEntry(name, storageKey);
    if (ownerDoc && storageKey && slices[name].merge) guardFrameStorage(name, ownerDoc, storageKey, getter);   // SY-SW

    // SY-D3: remember that this app can merge when it is open — the
    // closed-app proxy has no mergeFn of its own and needs to know.
    // And the app is live now: whatever conflict was deferred for it
    // is resolved by the mailbox flush right below (merge of the
    // parked cloud copy with local) and by every pull from here on.
    flagSet(MERGE_REG_KEY, name, !!storageKey && !!slices[name].merge);
    flagSet(DEFER_KEY, name, false);
    if (mergeBroken[name]) delete mergeBroken[name];   // SY-D6: a fresh registration gets a fresh chance

    // Mailbox flush: if remote data for this slice was carried here —
    // parked by the divergence guard while the app was closed, or
    // carried while the slice was unknown on this device — deliver it
    // now, through the (live, possibly merge-capable) slice:
    //   · mergeFn exists → merge(carried, local): BOTH sides' work
    //     survives. Marked dirty if the result differs from local —
    //     the converged state reaches the cloud on the next push.
    //   · no mergeFn → apply ONLY when local is empty (fresh-install
    //     restore case). Otherwise the parked snapshot is by
    //     construction older than this device's last successful push
    //     (the guard only parks for KNOWN slices when local diverged
    //     — and a diverged local always gets pushed) → dropped.
    // Either way the mailbox entry is CONSUMED (parked data never
    // replays twice).
    // SY-HOLD: the app came up with a fresh rescue copy, or with far
    // less than was last synced: held, and the parked cloud copy stays
    // in the mailbox (merging it into an app that could not load its
    // data would hand it to the same broken code).
    var heldNow = false;
    if (name !== "shell" && storageKey) {
      var regStr;
      try { var rv = slices[name].get(); regStr = (rv === null || rv === undefined) ? "null" : JSON.stringify(rv); }
      catch (eReg) { regStr = undefined; }
      heldNow = checkHold(name, regStr, true);
    }
    var carry = heldNow ? null : readCarry();
    if (carry && carry[name] !== undefined) {
      var data = carry[name];
      // SY6: consume-on-success. The old upfront delete meant a
      // throwing set() (quota via a strict setter, app bug) hit the
      // catch with the parked copy ALREADY GONE — the other
      // device's only surviving copy of its work, destroyed with
      // nothing applied. The entry is now removed only after the
      // flush landed (or was deliberately dropped); a failed flush
      // replays at the next registration.
      var consumeCarry = false;
      try {
        var local = null;
        try { local = slices[name].get(); } catch (e) { local = null; }

        var threw = false;
        if (slices[name].merge && local !== null && data !== null) {
          try {
            var merged = slices[name].merge(
              JSON.parse(JSON.stringify(local)), JSON.parse(JSON.stringify(data)));
            if (merged !== null && typeof merged !== "undefined") data = merged;
          } catch (e) {
            // MERGE-NOTE (Σ4): a bad merge on replay keeps local AND the
            // parked copy (SY-D6). Before, the parked cloud copy itself
            // was set over local here, the very loss SY-D6 rules out.
            threw = true;
            noteMergeBroken(name, e);
          }
        }
        if (threw) {
          try { console.error("[orOS sync] merge failed for \"" + name + "\" on open — local kept, cloud copy stays parked:"); } catch (e2) {}
        } else if (slices[name].merge && local !== null && data !== null) {
          var localStr = JSON.stringify(local);
          var dataStr  = JSON.stringify(data);
          if (dataStr !== localStr) markDirty();
          slices[name].set(data, { merged: true });
          consumeCarry = true;                  // landed — safe to consume
          recordBaseline(name, dataStr);       // flushed through set — synced-ish, push will confirm
        } else if (slices[name].merge && (local === null || data === null)) {
          // Degenerate pair (one side empty): whichever exists wins.
          if (data !== null) {
            slices[name].set(data);
            consumeCarry = true;
            markDirty();
          }
        } else {
          // Mergeless live slice: apply only the empty-local restore.
          // (SY3: reuse the `local` snapshot read at the top of the
          // flush — the second get() was leftover from an older shape
          // and could theoretically race the first read.)
          if (local === null || local === undefined) {
            slices[name].set(data);
            markDirty();
          }
          consumeCarry = true;   // applied restore OR deliberate drop
                                // (parked copy by construction older
                                // than this device's last push)
        }
      } catch (e) {
        // Failed flush — consumeCarry stays false, the parked copy
        // survives and replays at the next registration.
      }
      if (consumeCarry) {
        delete carry[name];
        writeCarry(carry);
      }
    }

    // SY-IMP: an import that waited for this app is merged now, with
    // the app's own merge, and goes up with the next push (no baseline:
    // it is this device's work). A held app keeps it waiting.
    var imps = heldNow ? null : readImports();
    if (imps && Array.isArray(imps[name]) && slices[name].merge) {
      try {
        var cur = slices[name].get();
        var out = cur;
        imps[name].forEach(function (d) {
          if (d === null || d === undefined) return;
          out = (out === null || out === undefined) ? d
            : slices[name].merge(JSON.parse(JSON.stringify(out)), JSON.parse(JSON.stringify(d)));
        });
        if (out !== null && out !== undefined && JSON.stringify(out) !== JSON.stringify(cur)) {
          slices[name].set(out, { merged: true });
          markDirty();
        }
        delete imps[name];
        writeImports(imps);
      } catch (eImp) {
        // Merge or store failed: the import keeps waiting for the next opening.
        try { console.error("[orOS sync] SY-IMP: waiting import for \"" + name + "\" not merged yet:", eImp); } catch (e2) {}
      }
    }

    // v0.7.1b: an app just OPENED — pull immediately so the freshly
    // registered (merge-capable) slice catches up what happened
    // elsewhere while it was closed. Without this, device B only
    // learned remote changes at the next interval tick; opening an
    // app was silently a no-sync event.
    if (isConnected() && passphrase) {
      setTimeout(function () { reconcile("register"); }, 100);
    }
  }

  // forCloud = true ONLY for the upload in pushAttempt (SY-D3): a
  // closed app whose conflict is deferred sends the CLOUD's own copy
  // (parked in the mailbox) instead of its local one — the cloud and
  // the other devices stay exactly as they are until this app opens
  // and merges. Manual export and the folder export pass nothing and
  // always carry this device's own local data.
  function collectPayload(forCloud) {
    reapClosedApps();                       // SY-D5
    var payload = { shell: null, apps: {}, meta: {} };
    var relayCarry = forCloud ? (readCarry() || {}) : null;
    Object.keys(slices).forEach(function (name) {
      var data;
      if (relayCarry && (mergeBroken[name] || (!slices[name].live && isDeferred(name)) || isHeld(name)) &&
          relayCarry[name] !== undefined && relayCarry[name] !== null) {
        data = JSON.parse(JSON.stringify(relayCarry[name]));
      } else if (relayCarry && isHeld(name)) {
        return;                               // SY-HOLD: the cloud has no copy; this one waits for the person
      } else {
        try { data = slices[name].get(); } catch (e) { data = null; }
      }
      if (name === "shell") payload.shell = data;
      else payload.apps[name] = data;
    });

    // Carry-forward: remote slices UNKNOWN on this device travel
    // forward untouched — a device must never wipe app data it
    // doesn't know about. Entries for KNOWN slices are NOT relayed
    // (the payload already carries that slice's local state) and
    // NOT dropped either (v0.8): they are parked divergence
    // lifelines waiting for the app's live registration + merge.
    // Their disposal is owned by the registerSlice flush.
    var carry = readCarry();
    if (carry) {
      Object.keys(carry).forEach(function (name) {
        if (!slices[name]) {
          payload.apps[name] = carry[name];   // unknown → relay forward
        }
      });
      // (No known-slice deletion here anymore — see comment above.)
    }

    var epoch = getWVEpoch();

    // CRITICAL SAFEGUARD: a mergeless slice (closed-app proxy) whose
    // local content is empty BUT lacks a baseline indicates "never
    // pushed before". DO NOT upload an empty blob for such slices —
    // it would overwrite non-empty data from other devices. Exception:
    // if the slice is empty AND baseline exists AND cloud is empty
    // (first-run on this device only), allow the push.
    var baselines = readBaselines();
    Object.keys(slices).forEach(function (name) {
      if (name === "shell") return;
      var data = payload.apps[name];
      if (!slices[name].merge &&
          (data === null || data === undefined ||
           JSON.stringify(data) === "{}" || JSON.stringify(data) === 'null') &&
          !baselines[name]) {
        // Slice has never been pushed; empty local = nothing to send
        delete payload.apps[name];
        console.warn('[orOS sync] Guarded empty slice:', name, '- not uploading');
      }
    });

    payload.meta = {
      lastPush: new Date().toISOString(),
      device:   navigator.userAgent.slice(0, 80),
      pwEpoch:  epoch > 0 ? epoch : 0   // SY-3: survive every push, not just
                                        // the changePassphrase upload — the
                                        // epoch must travel with the data or
                                        // the decryptBlob mismatch check
                                        // goes permanently silent.
    };
    var restoreN = localRestoreEpoch();     // A43: the restore epoch travels with every push
    if (restoreN > 0) payload.meta.restoreEpoch = restoreN;
    return payload;
  }

  // Apply ONE remote slice onto local state. Merge-aware, and —
  // v0.8 — divergence-aware:
  //
  //   1. Slice has a mergeFn AND both sides exist:
  //        merged = merge(local, remote)
  //      a thrown error degrades to plain remote-apply (LWW) so one
  //      bad merge never blocks syncing.
  //   2. Mergeless slice, local exists, local DIVERGES from its
  //      baseline (unpushed local work — the offline/closed-app
  //      case): remote is NEVER applied. It parks in the mailbox,
  //      the slice reports cloudStale → dirty → the next push
  //      uploads the local work as the new truth.
  //   3. Mergeless slice, local clean (or empty): classic LWW —
  //      remote replaces local. Safe: nothing local is unpushed.
  //
  // Returns { changed, cloudStale, data, baselineCandidate }:
  //   changed    — final differs from local → caller should set() it
  //   cloudStale — final differs from remote → converged result must
  //                reach the cloud via the next push
  //   baselineCandidate — string to record as the new baseline after
  //                a successful set() (null = do NOT touch baseline:
  //                the guarded skip kept local diverged on purpose)
  function applySlice(name, remoteData) {
    var slice = slices[name];

    var local = null;
    try { local = slice.get(); } catch (e) { local = null; }
    var localStr = local === null ? "null" : JSON.stringify(local);

    // SY-HOLD: a slice held for the person's decision takes nothing
    // from the cloud; the cloud copy is parked (and relayed by the
    // next upload) exactly as for a merge that throws (SY-D6).
    if (!holdApplying && checkHold(name, localStr, !slice.live)) {
      if (remoteData !== null && remoteData !== undefined) parkRemote(name, remoteData);
      return { changed: false, cloudStale: false, data: local, baselineCandidate: null };
    }

    // --- v0.8.1 divergence guard (mergeless slices only) ---
    // Unpushed local work: hold our ground, park theirs.
    // Discriminator (v0.8.1 fix): UNPUSHED = baseline missing OR
    // hash differs from baseline. The v0.8 "missing baseline =
    // clean" bootstrap was WRONG for the live failure: a device
    // upgraded mid-session carried an unpushed offline edit with NO
    // baseline yet, the guard read it as "clean" and allowed a
    // wholesale LWW wipe. A missing baseline is NOT proof of clean
    // — treat it as diverged and let the push prove otherwise.
    // Merge-capable slices are exempt (their mergeFn handles every
    // combination correctly, including missing baselines).
    if (!slice.merge && local !== null && remoteData !== null) {
      var remoteStr = JSON.stringify(remoteData);
      var unpushed = !baselineExists(name) ||
                     !baselineMatches(name, localStr);
      if (unpushed && remoteStr !== localStr) {
        // SY-D3 — TRUE CONFLICT on a closed app that CAN merge when
        // open: local has work the cloud never saw, AND the cloud
        // copy is not the one this device last synced (or nothing was
        // ever synced here). Pushing local would replace the other
        // device's work in the cloud — and on that device, where a
        // clean proxy would then adopt it. Instead: keep local, park
        // the cloud copy, relay it untouched (collectPayload), and
        // let the app's own merge join both the next time it opens
        // here. Nothing is overwritten anywhere in the meantime.
        // (Only-local-changed — cloud still equals the baseline — is
        // not a conflict and takes the old path below: local goes up.)
        if (!slice.live && flagHas(MERGE_REG_KEY, name) &&
            (isDeferred(name) || !baselineExists(name) ||
             !baselineMatches(name, remoteStr))) {
          parkRemote(name, remoteData);
          flagSet(DEFER_KEY, name, true);
          return {
            changed: false,
            cloudStale: false,         // the cloud keeps its own copy
            data: local,
            baselineCandidate: null
          };
        }
        parkRemote(name, remoteData);
        return {
          changed: false,
          cloudStale: true,          // local must reach the cloud instead
          data: local,
          baselineCandidate: null    // local stays "diverged" until ITS push
        };
      }
      // Both sides ended up identical: nothing left to defer.
      if (remoteStr === localStr && isDeferred(name)) flagSet(DEFER_KEY, name, false);
    }

    var final = remoteData;
    if (slice.merge && local !== null && remoteData !== null) {
      try {
        // Clone BOTH inputs: merge functions stay pure, caller-owned
        // state is never mutated by a merge that misbehaves.
        final = slice.merge(JSON.parse(localStr), JSON.parse(JSON.stringify(remoteData)));
        if (final === null || typeof final === "undefined") final = remoteData;
        if (mergeBroken[name]) delete mergeBroken[name];
      } catch (e) {
        // SY-D6 — A MERGE THAT THROWS MUST NOT COST ANYBODY'S DATA.
        // The old fallback was "take the remote copy" ("degrade to
        // LWW, keep syncing"): one exception inside an app's merge
        // function silently replaced this device's data with the
        // cloud's. Now nothing is replaced on either side: local
        // stays, the cloud copy is parked and relayed untouched by
        // the next upload (same mechanics as a deferred slice), and
        // the failure is in the console. The slice simply does not
        // sync until its merge works again.
        try { console.error("[orOS sync] merge failed for \"" + name + "\" — local kept, cloud copy relayed:", e); } catch (e2) {}
        noteMergeBroken(name, e);   // MERGE-NOTE (Σ4)
        parkRemote(name, remoteData);
        return {
          changed: false,
          cloudStale: false,
          data: local,
          baselineCandidate: null
        };
      }
    }

    var finalStr = final === null ? "null" : JSON.stringify(final);
    return {
      changed: finalStr !== localStr,
      cloudStale: finalStr !== (remoteData === null ? "null" : JSON.stringify(remoteData)),
      data: final,
      baselineCandidate: finalStr       // applied (or already equal) → synced
    };
  }

  // SY-R: forget everything this device still holds about a retired
  // slice (registry entry, mailbox copy, baseline, deferral flag).
  function purgeRetired() {
    Object.keys(RETIRED_SLICES).forEach(function (name) {
      try {
        var reg = readJson(SLICES_KEY);
        if (reg && reg[name] !== undefined) { delete reg[name]; writeJson(SLICES_KEY, reg); }
        var carry = readCarry();
        if (carry && carry[name] !== undefined) { delete carry[name]; writeCarry(carry); }
        var base = readJson(BASELINES_KEY);
        if (base && base[name] !== undefined) { delete base[name]; writeJson(BASELINES_KEY, base); }
        flagSet(DEFER_KEY, name, false);
        flagSet(MERGE_REG_KEY, name, false);
      } catch (e) {}
    });
  }

  // SY-L1 — NO RE-UPLOAD OF WHAT THE CLOUD ALREADY HOLDS. An app may
  // store a merge result in a slightly different shape than the merge
  // returned (Podcasts 0.47-0.48: an empty queue gained "sh":{} in
  // every merge and lost it again on store). The engine compared the
  // MERGE OUTPUT with the cloud, saw a difference at every pull and
  // re-uploaded identical content at every reconcile, on every
  // device, for ever. What counts is what the slice holds after
  // set(): when that equals the cloud copy exactly, nothing is stale,
  // and the baseline describes the stored content. Any other case
  // keeps the old behaviour (this can only remove a needless upload).
  function settleApplied(name, r, remoteData) {
    if (!r.cloudStale) return;
    var stored;
    try {
      var v = slices[name].get();
      stored = (v === null || v === undefined) ? "null" : JSON.stringify(v);
    } catch (e) { return; }
    var remoteStr = (remoteData === null || remoteData === undefined) ? "null" : JSON.stringify(remoteData);
    if (stored !== remoteStr) return;
    r.cloudStale = false;
    if (r.baselineCandidate !== null) r.baselineCandidate = stored;
  }

  // SY-Z: a slice write the store refused is tried once more after the
  // device's own caches of internet data are gone (freeDeviceCaches);
  // still refused → it throws, and applyPayload reports it as before.
  function setFreeing(name, data, opts) {
    try { slices[name].set(data, opts); }
    catch (e) {
      if (!freeDeviceCaches()) throw e;
      slices[name].set(data, opts);
    }
  }

  function applyPayload(payload) {
    if (!payload) return 0;
    reapClosedApps();                       // SY-D5
    storeFailed = false;                    // SY-Q1: this apply parks everything again
    var applied = 0;
    var cloudStaleAny = false;
    var failed = [];                        // A37: slices not written (quota, setter threw)

    if (payload.shell && slices.shell) {
      var rs = applySlice("shell", payload.shell);
      if (rs.changed) {
        try {
          setFreeing("shell", rs.data, { merged: !!slices.shell.merge });
          settleApplied("shell", rs, payload.shell);
          if (rs.baselineCandidate !== null && !importApplying) recordBaseline("shell", rs.baselineCandidate);   // SY-IMP
          applied++;
        } catch (e) { failed.push("shell"); }
      } else if (rs.baselineCandidate !== null) {
        // Clean no-op apply: refresh/keep the baseline honest —
        // same convergence-reset contract as the apps branch below.
        recordBaseline("shell", rs.baselineCandidate);
      }
      if (rs.cloudStale) cloudStaleAny = true;
    }

    if (payload.apps) {
      var unknownIn = {};
      Object.keys(payload.apps).forEach(function (name) {
        var data = payload.apps[name];
        if (data === null || data === undefined) return;
        if (RETIRED_SLICES[name]) return;   // SY-R: neither applied nor carried
        if (slices[name] && importApplying && !slices[name].live && flagHas(MERGE_REG_KEY, name)) {
          // SY-IMP: waits for the app's own merge (see importApplying).
          try {
            var imps = readImports();
            imps[name] = (Array.isArray(imps[name]) ? imps[name] : []).concat([data]);
            writeImports(imps);
            applied++;
          } catch (e) { failed.push(name); }
          return;
        }
        if (slices[name]) {
          var ra = applySlice(name, data);
          if (ra.changed) {
            try {
              setFreeing(name, ra.data, { merged: !!slices[name].merge });
              settleApplied(name, ra, data);
              if (ra.baselineCandidate !== null && !importApplying) recordBaseline(name, ra.baselineCandidate);   // SY-IMP
              applied++;
            } catch (e) { failed.push(name); }
          } else if (ra.baselineCandidate !== null) {
            // Clean no-op (local == remote == synced content): keep the
            // baseline honest. This is also the convergence reset for
            // the device that just got back the very content it pushed.
            recordBaseline(name, ra.baselineCandidate);
          }
          if (ra.cloudStale) cloudStaleAny = true;
        } else {
          // Unknown slice: park it in the carry mailbox. Never dropped,
          // never overwritten — the next push relays it forward.
          // v0.9.2 FRESH read-modify-write: parkRemote() may have
          // written the mailbox EARLIER in this same loop (a diverged
          // known slice guarding itself). A snapshot taken before the
          // loop would silently clobber that park — destroying the
          // other device's only surviving copy of its work.
          // SY-Z: collected here and written ONCE after the loop (one
          // packing per pull instead of one per unknown app), still as
          // a fresh read-modify-write of the mailbox.
          unknownIn[name] = data;
        }
      });
      if (Object.keys(unknownIn).length) {
        var liveCarry = readCarry() || {};
        Object.keys(unknownIn).forEach(function (name) { liveCarry[name] = unknownIn[name]; });
        writeCarry(liveCarry);
      }
    }

    // Merge convergence OR guarded divergence produced something the
    // cloud lacks → mark dirty → the very next push uploads the
    // converged/diverged state. THIS is what stops both the classic
    // two-open-devices ping-pong AND the offline-proxy wipe: the
    // winning content is always what reaches the cloud, never
    // an artifact of apply-order.
    if (cloudStaleAny) markDirty();

    // A37 / A69c: say which slices did not land, instead of dropping
    // the failure. A mailbox copy that could not be kept (SY-Q1) is a
    // failure of the same kind (the store is full). Nothing else
    // changes: a slice not written keeps no baseline, so the next pull
    // tries it again.
    if (storeFailed && failed.indexOf("mailbox") === -1) failed.push("mailbox");
    lastApplyFailed = failed;
    if (failed.length) {
      applyFailListeners.forEach(function (fn) {
        try { fn(failed.slice()); } catch (e) {}
      });
    }

    return applied;
  }
  
  
  // ---------- Backups ----------
  function backupExistingRemote() {
    var name = BACKUP_PREFIX.slice(1) + new Date().toISOString().replace(/[:.]/g, "-") + ".json";
    return provider.backupCopy(name)   // SY-D2: a refused copy (nothing
                                       // to copy) is NOT a backup
      .catch(function () { return false; });   // nothing pushed yet — fine
  }

  // SY-D2 — spaced cloud backups. A copy before EVERY push with only
  // the newest few kept meant the whole safety net covered the last
  // minute of typing (a push follows every 5s burst). Now: one copy
  // per device per day, newest MAX_BACKUPS kept — a week of history
  // from one device. The copy is the blob as it was BEFORE today's
  // first push, i.e. yesterday's last state. Best-effort, as before:
  // a failed copy never blocks the push and is retried at the next.
  function maybeBackup() {
    if (cloudRev === null) return Promise.resolve(false);   // empty cloud — nothing to copy
    if (cloudIsSignal) return Promise.resolve(false);       // SOS-1: a signal holds no data
    var last = parseInt(localStorage.getItem(BACKUP_STAMP_KEY) || "0", 10) || 0;
    var now = Date.now();
    if (last > now) last = 0;                               // clock moved back
    if (now - last < BACKUP_EVERY_MS) return Promise.resolve(false);
    return backupExistingRemote().then(function (made) {
      if (!made) return false;
      try { localStorage.setItem(BACKUP_STAMP_KEY, String(now)); } catch (e) {}
      return pruneBackups().then(function () { return true; });
    });
  }

  function pruneBackups() {
    return provider.backupList()
      .then(function (list) {
        var backups = list.slice()
          .sort(function (a, b) { return a.name < b.name ? 1 : -1; });

        var doomed = backups.slice(MAX_BACKUPS);
        return Promise.all(doomed.map(function (f) {
          return provider.backupDelete(f.name).catch(function () {});
        }));
      })
      .catch(function () { /* best-effort */ });
  }

  // ---------- A43: restore a cloud backup (rollback) ----------
  // Settings › Sync lists the cloud backups; Restore puts one of them
  // back as THE state, on every device. It is a rollback, not a merge:
  // merging an old copy with today's data would bring nothing back
  // that a merge had not already kept.
  //   1. this device's state is saved first as a local rescue file
  //      (the shell's sink writes it to /internal/Rescue), and the
  //      cloud blob as it is now becomes one more backup copy, so a
  //      restore can itself be undone;
  //   2. the backup is decrypted with the current passphrase, or with
  //      the old one it was sealed with ("restore-oldpass" asks);
  //   3. the restored state is uploaded conditionally (rev) with a
  //      higher meta.restoreEpoch, then replaces the local state;
  //   4. another device whose pull sees a restoreEpoch newer than the
  //      one it knows saves its own rescue copy (required when it has
  //      unpushed work) and takes the cloud whole (followRestore).
  // An older bundle ignores the field and merges as before. Apps this
  // device knows that the backup does not hold keep their local data
  // (nothing is lost; they are uploaded with it). Vault Drive files
  // are not part of the blob and are not touched.
  var RESTORE_EPOCH_KEY = "oros-sync-restore-epoch";   // { cloud, n, adopt? }
  var rescueSink = null;
  var restoreListeners = [];

  function cloudIdNow() {
    try { return localStorage.getItem(CLOUD_ID_KEY) || "dropbox"; } catch (e) { return "dropbox"; }
  }
  // The epoch this device last took from (or wrote to) this cloud;
  // 0 when it knows none.
  function localRestoreEpoch() {
    var r = readJson(RESTORE_EPOCH_KEY);
    return (r && r.cloud === cloudIdNow()) ? (r.n | 0) : 0;
  }
  function saveRestoreEpoch(n) {
    writeJson(RESTORE_EPOCH_KEY, { cloud: cloudIdNow(), n: Math.max(0, n | 0) });
  }
  // Seen on a normal pull: remember the cloud's epoch (never lower it).
  function noteRestoreEpoch(n) {
    var r = readJson(RESTORE_EPOCH_KEY);
    if (r && r.cloud === cloudIdNow() && !r.adopt && (r.n | 0) >= n) return;
    if (!r && !(n > 0)) return;
    saveRestoreEpoch(Math.max(n, (r && r.cloud === cloudIdNow()) ? (r.n | 0) : 0));
  }
  // Does a pull of a blob with restoreEpoch cloudN have to roll back?
  //   · a record for this cloud: when the cloud's epoch is newer;
  //   · a record for another cloud (adopt): first contact with this
  //     one, its data is merged as on any first connection;
  //   · no record (bundle before A43): only a device that synced
  //     before (it has baselines) follows; a new device just applies.
  function restoreNeeded(cloudN) {
    if (!(cloudN > 0)) return false;
    var r = readJson(RESTORE_EPOCH_KEY);
    if (r && r.cloud === cloudIdNow()) return !r.adopt && cloudN > (r.n | 0);
    if (r) return false;
    return Object.keys(readBaselines()).length > 0;
  }

  // Local rescue copy (the exportData format, importable again).
  // Resolves true once the sink stored it, false without a sink or
  // when it failed.
  function rescueLocal(reason) {
    if (typeof rescueSink !== "function") return Promise.resolve(false);
    var text;
    try {
      var p = collectPayload();
      p.meta = { ver: BLOB_VERSION, exportedAt: new Date().toISOString(), rescue: reason };
      text = JSON.stringify(p, null, 2);
    } catch (e) { return Promise.resolve(false); }
    return Promise.resolve()
      .then(function () { return rescueSink(text, reason); })
      .then(function (ok) { return ok !== false; }, function () { return false; });
  }

  function emitRestored(info) {
    restoreListeners.forEach(function (fn) { try { fn(info); } catch (e) {} });
  }

  // Replace the local state with `target` (a decrypted payload).
  // Known slices are set as they are (no merge, no divergence guard),
  // their parked copies and deferral flags dropped, their baselines
  // recorded from what they now hold. Unknown slices replace the
  // mailbox; mailbox entries the target does not hold are dropped.
  // Returns { applied, failed, extra }: extra = known slices with
  // local data that the target does not hold (they keep it).
  function applyRollback(target) {
    reapClosedApps();                       // SY-D5
    storeFailed = false;
    var failed = [], extra = [], applied = 0;
    var apps = (target && target.apps) || {};
    var carry = readCarry() || {};

    function put(name, data) {
      try { slices[name].set(data, { merged: false, restored: true }); }
      catch (e) { failed.push(name); return false; }
      var v;
      try { v = slices[name].get(); } catch (e) { v = data; }
      recordBaseline(name, (v === null || v === undefined) ? "null" : JSON.stringify(v));
      flagSet(DEFER_KEY, name, false);
      if (mergeBroken[name]) delete mergeBroken[name];
      if (isHeld(name)) { markRescueSeen(name); unhold(name); }   // SY-HOLD: a restore is the person's choice
      applied++;
      return true;
    }

    if (slices.shell && target.shell !== null && target.shell !== undefined) put("shell", target.shell);
    Object.keys(apps).forEach(function (name) {
      var data = apps[name];
      if (data === null || data === undefined || RETIRED_SLICES[name]) return;
      if (slices[name]) {
        if (put(name, data)) delete carry[name];
      } else {
        carry[name] = data;
      }
    });
    Object.keys(carry).forEach(function (name) {
      if (!slices[name] && (apps[name] === null || apps[name] === undefined)) delete carry[name];
    });
    writeCarry(carry);

    Object.keys(slices).forEach(function (name) {
      var held = name === "shell" ? target.shell : apps[name];
      if (held !== null && held !== undefined) return;
      var v = null;
      try { v = slices[name].get(); } catch (e) { v = null; }
      if (v !== null && v !== undefined && JSON.stringify(v) !== "{}") extra.push(name);
    });

    if (storeFailed) failed.push("mailbox");
    lastApplyFailed = failed;
    if (failed.length) {
      applyFailListeners.forEach(function (fn) {
        try { fn(failed.slice()); } catch (e) {}
      });
    }
    return { applied: applied, failed: failed, extra: extra };
  }

  // syncDown's leg for a blob restored elsewhere.
  function followRestore(payload, cloud, n) {
    var mustRescue = isDirty();             // unpushed work exists only here
    return rescueLocal("restore-elsewhere").then(function (rescued) {
      if (!rescued && mustRescue) throw new Error("restore-rescue-failed");
      var r = applyRollback(payload);
      // A slice that could not be written keeps the old epoch, so the
      // next pull rolls back again instead of merging the old data up.
      saveRestoreEpoch(r.failed.length ? n - 1 : n);
      lastSuccessfulPullAt = Date.now();
      cloudRev = cloud.rev;
      if (!r.failed.length) {
        if (r.extra.length) markDirty();    // apps the cloud does not hold go up
        else clearDirty();
      }
      emitRestored({ here: false, from: (payload.meta && payload.meta.restoredFrom) || "",
                     rescued: rescued, failed: r.failed.slice() });
      return { ok: true, empty: false, applied: r.applied, failed: r.failed.slice(), restored: true };
    });
  }

  // "orOS-backup-2026-10-17T08-30-00-000Z.json" → ISO time ("" if not ours).
  function backupTime(name) {
    var m = /^orOS-backup-(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z\.json$/.exec(String(name));
    return m ? m[1] + "T" + m[2] + ":" + m[3] + ":" + m[4] + "." + m[5] + "Z" : "";
  }

  // Newest first, at most MAX_BACKUPS: [{ name, size, at }].
  function listBackups() {
    if (!isConnected()) return Promise.reject(new Error("not-connected"));
    return provider.backupList().then(function (list) {
      return (list || []).filter(function (e) { return backupTime(e.name); })
        .sort(function (a, b) { return a.name < b.name ? 1 : -1; })
        .slice(0, MAX_BACKUPS)
        .map(function (e) { return { name: e.name, size: e.size || 0, at: backupTime(e.name) }; });
    });
  }

  function isDecryptFailure(err) {
    return !!err && (err.name === "OperationError" || /OperationError/.test(err.message || ""));
  }

  // What the restore uploads: the backup's slices, plus the known
  // slices it does not hold with this device's data.
  function restorePayload(target, name, n) {
    var apps = {};
    Object.keys(target.apps || {}).forEach(function (k) {
      var d = target.apps[k];
      if (d !== null && d !== undefined && !RETIRED_SLICES[k]) apps[k] = d;
    });
    var shell = (target.shell === undefined) ? null : target.shell;
    Object.keys(slices).forEach(function (k) {
      if (k === "shell" ? shell !== null : apps[k] !== undefined) return;
      var v = null;
      try { v = slices[k].get(); } catch (e) { v = null; }
      if (v === null || v === undefined || JSON.stringify(v) === "{}") return;
      if (k === "shell") shell = v; else apps[k] = v;
    });
    var epoch = getWVEpoch();
    return {
      shell: shell, apps: apps,
      meta: {
        lastPush: new Date().toISOString(),
        device: navigator.userAgent.slice(0, 80),
        pwEpoch: epoch > 0 ? epoch : 0,
        restoreEpoch: n,
        restoredFrom: name
      }
    };
  }

  // One conditional upload of the restored state (retried, bounded,
  // when another device wrote in between).
  function writeRestore(name, target, attempt) {
    var rev, payload, text;
    return provider.blobGet().then(function (cloud) {
      rev = cloud.rev;
      if (rev === undefined) throw new Error("cloud-rev-unknown");
      if (!cloud.text) return 0;
      // A cloud this passphrase cannot read is never replaced (Trap 3).
      return decryptBlob(cloud.text).then(function (cur) {
        return (cur && cur.meta && cur.meta.restoreEpoch) | 0;
      });
    }).then(function (cloudN) {
      var n = Math.max(cloudN, localRestoreEpoch()) + 1;
      payload = restorePayload(target, name, n);
      return encryptBlob(payload);
    }).then(function (t) {
      text = t;
      return rev === null ? false : backupExistingRemote();   // the state before the restore
    }).then(function () {
      return provider.blobPut(text, rev);
    }).then(function (put) {
      return { put: put, payload: payload };
    }, function (err) {
      if (err && err.message === "cloud-changed" && attempt < MAX_PUSH_RETRIES) {
        return writeRestore(name, target, attempt + 1);
      }
      throw err;
    });
  }

  function restoreBackup(name, oldPass) {
    if (suspended)      return Promise.reject(new Error("engine-suspended"));
    if (!isConnected()) return Promise.reject(new Error("not-connected"));
    if (!passphrase)    return Promise.reject(new Error("no-passphrase"));
    if (pushInFlight || reconcileInFlight) return Promise.reject(new Error("push already in flight"));
    if (pullInFlight)   return Promise.reject(new Error("pull already in flight"));
    if (!backupTime(name)) return Promise.reject(new Error("restore-missing"));

    pushInFlight = true;
    var target;
    return provider.backupGet(name).then(function (text) {
      if (!text) throw new Error("restore-missing");
      return decryptBlob(text).catch(function (err) {
        if (!isDecryptFailure(err)) throw err;
        if (!oldPass) throw new Error("restore-oldpass");
        return withPass(oldPass, function () { return decryptBlob(text); }).catch(function (e2) {
          throw isDecryptFailure(e2) ? new Error("restore-oldpass-wrong") : e2;
        });
      });
    }).then(function (payload) {
      if (!payload || typeof payload !== "object" || (!payload.shell && !payload.apps)) {
        throw new Error("restore-missing");
      }
      target = payload;
      return rescueLocal("restore");
    }).then(function (rescued) {
      if (!rescued) throw new Error("restore-rescue-failed");
      return writeRestore(name, target, 0);
    }).then(function (w) {
      cloudRev = w.put.rev;
      lastSuccessfulPullAt = Date.now();
      var r = applyRollback(target);
      r.extra.forEach(function (k) {
        var d = k === "shell" ? w.payload.shell : w.payload.apps[k];
        recordBaseline(k, (d === null || d === undefined) ? "null" : JSON.stringify(d));
      });
      var n = w.payload.meta.restoreEpoch;
      saveRestoreEpoch(r.failed.length ? n - 1 : n);
      if (!r.failed.length) clearDirty();
      emitRestored({ here: true, from: name, rescued: true, failed: r.failed.slice() });
      return { ok: true, applied: r.applied, failed: r.failed.slice(), epoch: n };
    }).finally(function () {
      pushInFlight = false;
    });
  }

  // ---------- Dirty flag ----------
  // SY-Q1: the dirty state also lives in memory. On a full store the
  // persisted flag cannot be written, and markDirty() used to THROW
  // into whoever called it — every app save, the shell's settings,
  // the alarm engine (a due alarm then never rang).
  var dirtyMem = false;
  function markDirty() {
    dirtyGen++;                                // sync #1
    dirtyMem = true;
    try { localStorage.setItem(DIRTY_KEY, "1"); } catch (e) {}
    resetDebounce();
  }

  // v0.7.1 — sync-on-change, debounced.
  // Five seconds of quiet after the LAST edit → full reconcile
  // (pull → merge → push). Burst edits coalesce into ONE round-trip.
  //
  // Safety properties (all inherited, nothing new to prove):
  //   · Fires only if STILL dirty — a successful push in between
  //     (hide/interval/debounce) cleared the flag and we no-op.
  //   · reconcile()'s in-flight guards absorb overlap with a running
  //     interval/visible reconcile — worst case it's a no-op.
  //   · Merge convergence marks dirty inside applyPayload → the
  //     converged state reaches the cloud ~5s later without waiting
  //     for the interval. Determinism prevents loops: once cloud ==
  //     local == merged, cloudStale goes false and the flag stays clean.
  //   · Zero cost offline / locked: timer arms only when a push could
  //     actually succeed (connected + passphrase).
  function resetDebounce() {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (!isConnected() || !passphrase) return;   // nothing to send anyway
    debounceTimer = setTimeout(debounceFire, DEBOUNCE_MS);
  }
  function debounceFire() {
    debounceTimer = null;
    if (!isDirty()) return;                      // already pushed elsewhere
    if (reconcileInFlight || pushInFlight || pullInFlight) {
      // SP5: the timer is consumed but the engine is busy with
      // another flight — this raced edit's ONLY scheduled uploader
      // just vanished, stranding it for the interval (default
      // 3 min) or the next user event. Re-arm short: retry as soon
      // as the engine frees up. Still isDirty()-guarded — a
      // converged state no-ops and never loops.
      debounceTimer = setTimeout(debounceFire, 1000);
      return;
    }
    reconcile("debounce");
  }
  function clearDirty() {
    dirtyMem = false;
    try { localStorage.removeItem(DIRTY_KEY); } catch (e) {}
  }
  function isDirty() {
    if (dirtyMem) return true;
    try { return localStorage.getItem(DIRTY_KEY) === "1"; } catch (e) { return false; }
  }

  // ---------- Pull / Push ----------
  
    // v0.9 Part 4 — PUSH GUARD (Trap 3: stale-passphrase overwrite).
  // Never overwrite a cloud blob this device's passphrase cannot
  // decrypt. A device whose passphrase changed ELSEWHERE (this
  // whole saga's origin) that force-pushes or pushes on tab-hide
  // would re-encrypt the cloud with the OLD passphrase and lock out
  // every correctly-updated device. Verification = download + try
  // decrypt; skipped while a recent pull already proved it
  // (reconcile's pull→push pair costs nothing extra). Empty cloud =
  // nothing to protect. Network failures REJECT this chain and the
  // push is refused (offline it could not land anyway) — every other
  // failure surfaces at upload time.
  var PULL_TRUST_MS = 30000;

    function ensureCloudReadable() {
    if (Date.now() - lastSuccessfulPullAt < PULL_TRUST_MS) {
      return Promise.resolve();
    }
    return provider.blobRead()
      .then(function (text) {
        // null = empty cloud (nothing to protect). ANY OTHER failure
        // is an INCONCLUSIVE check — a server error must NOT be
        // laundered into "empty cloud = free to overwrite": that
        // re-opens the exact Trap-3 hole this guard exists to close
        // (stale local passphrase + indeterminate cloud → overwrite).
        // Reject → the push refuses to run; the next attempt rechecks.
        // SY1: empty IS conclusive — arm the trust window so pushes on
        // a persistently empty cloud don't re-download every time
        // (pull() already does this in its own empty branch).
        if (text === null) lastSuccessfulPullAt = Date.now();
        return text;
      })
      .then(function (blobText) {
        if (!blobText) return;
        // SOS-1: an SOS or reset signal is never overwritten unless this
        // device may take the cloud over (judgeCloud "adopt").
        return judgeCloud(envOf(blobText), cloudRev).then(function (verdict) {
          if (verdict === "adopt") { lastSuccessfulPullAt = Date.now(); return; }
          return decryptBlob(blobText).then(function () {
            lastSuccessfulPullAt = Date.now();   // proven — window re-arms
          });
        });
        // OperationError rejects the chain → push refuses to run.
      });
  }


  // SY-D1: the download-decrypt-apply core, shared by pull() and by
  // push()'s "learn the cloud first" / conflict-retry legs (which
  // already hold the push lock and must not go through pull()'s
  // entry gates). cloudRev moves ONLY after the blob was decrypted
  // and applied — a rev we could not read or apply is never ours.
  function syncDown() {
    return provider.blobGet().then(function (cloud) {
      if (!cloud.text) {
        lastSuccessfulPullAt = Date.now();   // empty cloud — any passphrase OK
        cloudRev = null;
        cloudIsSignal = false;
        return { ok: true, empty: true, applied: 0 };
      }
      var env = envOf(cloud.text);
      return judgeCloud(env, cloud.rev).then(function (verdict) {
      if (verdict === "adopt") {
        // SOS-1: a signal this device may replace counts as an empty
        // cloud; the next push replaces exactly this revision.
        lastSuccessfulPullAt = Date.now();
        cloudRev = cloud.rev;
        cloudIsSignal = true;
        return { ok: true, empty: true, applied: 0 };
      }
      return decryptBlob(cloud.text).then(function (payload) {
        cloudIsSignal = false;
        signalSeen = null;
        if (env && sigShape(env.sig)) noteSos(env.sig);   // SOS-1: carried on in every write
        var restoreN = (payload && payload.meta && payload.meta.restoreEpoch) | 0;   // A43
        if (restoreNeeded(restoreN)) return followRestore(payload, cloud, restoreN);
        var applied = applyPayload(payload);
        noteRestoreEpoch(restoreN);
        lastSuccessfulPullAt = Date.now(); // passphrase PROVEN against cloud
        cloudRev = cloud.rev;              // may be undefined (fallback race) → push re-learns
        return { ok: true, empty: false, applied: applied, failed: lastApplyFailed.slice() };
      });
      });
    });
  }

  function pull() {
    if (suspended)      return Promise.reject(new Error("engine-suspended"));
    if (!isConnected()) return Promise.reject(new Error("not-connected"));
    if (!passphrase)    return Promise.reject(new Error("no-passphrase"));
    // SP2: the manual UI paths (Pull button, shortcut, sync dot,
    // unlock flow) call pull() DIRECTLY — unlike reconcile, nothing
    // upstream guarantees an idle engine. A pull racing a push
    // downloads the PRE-push cloud and then LWW-applies it over the
    // just-uploaded state (local clean, baseline = new) → silent
    // local/cloud split with a clean dirty flag. Refuse instead —
    // the honest error beats the silent clobber. Two concurrent
    // pulls are equally refused (double-apply of merges).
    if (pushInFlight)   return Promise.reject(new Error("push already in flight"));
    if (pullInFlight)   return Promise.reject(new Error("pull already in flight"));

    pullInFlight = true;
    return syncDown()
      .catch(function (err) {
        console.error("orOS sync: pull() failed:", err);
        throw err;
      })
      .finally(function () {
        pullInFlight = false;
      });
  }

  function push() {
    if (suspended)      return Promise.reject(new Error("engine-suspended"));
    if (!isConnected()) return Promise.reject(new Error("not-connected"));
    if (!passphrase)    return Promise.reject(new Error("no-passphrase"));
    if (pushInFlight)   return Promise.reject(new Error("push already in flight"));
    // SY5: the SP2 mirror. A push racing an in-flight pull uploads
    // the FRESH local state, while the pull then applies the
    // PRE-upload cloud over it — local silently reverts to the older
    // remote, and because final == remote the dirty flag stays
    // clean (cloudStale false): only the next interval pull
    // self-heals it. Unsequenced callers are the manual shortcut,
    // tab-hide autoSyncAttempt and any direct UI push. Refuse — the
    // honest busy beats the transient revert. Safe for reconcile():
    // its pull().then(push) chain runs AFTER pull's .finally
    // released the flag, so the sequenced path never trips this.
    if (pullInFlight)   return Promise.reject(new Error("pull already in flight"));

    pushInFlight = true;
    return pushAttempt(0)
      .finally(function () {
        pushInFlight = false;
      });
  }

  // SY-D1: one conditional upload round. Called again (bounded) after
  // a refused write, each time with a FRESH payload collected after
  // the cloud's newer state was pulled and merged.
  function pushAttempt(attempt) {
    // Unknown cloud (no pull yet this session, or a conflict just told
    // us it moved): learn it first — download, decrypt, apply.
    var learn = (cloudRev === undefined) ? syncDown() : Promise.resolve();
    var payload = null;
    var encryptedText = null;
    var dirtyGenAtCollect = 0;
    var revAtCollect;

    return learn
      .then(function () {
        // SY-HOLD: a slice that became held since the last download has
        // no parked cloud copy yet: download again, so the upload can
        // relay the cloud's copy of it instead of this device's.
        if (cloudRev !== undefined && checkAllHolds().length) return syncDown();
      })
      .then(function () {
        // Still unknown = the provider gave us no revision at all.
        // Refuse: an unconditional overwrite is exactly what this
        // engine no longer does.
        if (cloudRev === undefined) throw new Error("cloud-rev-unknown");
        // SY-Q1: a cloud copy this device had to keep (mailbox,
        // deferral flag) could not be saved — uploading now would
        // replace it. Forget the rev so the next attempt downloads,
        // applies and parks again.
        if (storeFailed) {
          cloudRev = undefined;
          throw new Error("storage-full");
        }
        payload = collectPayload(true);   // SY-D3: deferred closed apps relay the cloud copy
        dirtyGenAtCollect = dirtyGen;   // sync #1: generation of the
                                        // dirty state this payload
                                        // represents. Edits landing
                                        // after this point are NOT in
                                        // this upload — their flag
                                        // must survive the push.
        revAtCollect = cloudRev;        // the state this payload was merged against
        return ensureCloudReadable();
      })
      .then(function () { return encryptBlob(payload); })
      .then(function (text) {
        encryptedText = text;
        return maybeBackup();           // SY-D2
      })
      .then(function () {
        return provider.blobPut(encryptedText, revAtCollect)
          .catch(function (err) {
            if (err && err.message === "cloud-changed") cloudRev = undefined;   // the cloud moved — look again
            throw err;
          });
      })
      .then(function (put) {
        // The blob in the cloud is now exactly our payload.
        cloudRev = put.rev;
        cloudIsSignal = false;
        adoptRev = null;
        // v0.8: the push that just succeeded IS the moment "what the
        // cloud holds" and "what the local slices hold" became one.
        // Record the baselines for every slice we just uploaded —
        // this is what makes the NEXT pull able to tell "local has
        // unpushed work" (hash ≠ baseline) from "local is exactly
        // what we shipped" (hash == baseline → clean LWW apply OK).
        // #S2-fix: baseline describes the PAYLOAD WE UPLOADED, not a
        // re-read of live state. Between collectPayload() and this
        // success moment, a user edit can change a slice — stamping
        // THAT as "synced" (while the cloud holds the older payload)
        // defeats the next pull's divergence guard and lets a remote
        // LWW wipe the newer local edit. The payload snapshot taken
        // at collect time is exactly what the cloud now holds.
        Object.keys(slices).forEach(function (name) {
          // SY-D3: a deferred slice uploaded the CLOUD's copy, not its
          // local one — that is no proof of "local is synced".
          if (mergeBroken[name] || (!slices[name].live && isDeferred(name))) return;
          if (isHeld(name)) return;            // SY-HOLD: relayed the cloud copy (or nothing)
          var data = (name === "shell") ? payload.shell : payload.apps[name];
          recordBaseline(name, (data === null || data === undefined) ? "null" : JSON.stringify(data));
        });
        // sync #1: clear the flag ONLY when no markDirty() landed
        // between collectPayload() and this success moment. An edit
        // that raced the upload is by construction NOT in this
        // payload — wiping its flag would strand it until the next
        // unrelated edit. Keeping the flag makes the 5s debounce /
        // interval push the raced edit normally.
        if (dirtyGen === dirtyGenAtCollect) clearDirty();
        return { ok: true };
      })
      .catch(function (err) {
        if (err && err.message === "cloud-changed" && attempt < MAX_PUSH_RETRIES) {
          return pushAttempt(attempt + 1);   // pull + merge + fresh payload
        }
        throw err;   // dirty flag untouched — nothing was uploaded
      });
  }

  // ---------- Auto engine ----------

  // Full reconcile: pull → merge/guard → push-if-needed. Used by
  // boot, the periodic interval, tab-visible, "online" and app
  // register. The pull itself may set the dirty flag (merge
  // convergence OR guarded divergence) — intentional, that's how
  // merged/local-won results propagate. Guarded: never two
  // reconciles or a reconcile racing a manual push.
  function reconcile(reason) {
    if (suspended) return;                      // factory reset owns the engine
    if (!isConnected() || !passphrase) return;
    if (!navigator.onLine) return;
    // SY-R1: a manual pull in flight is ALSO a busy engine — entering
    // here made pull() reject ("pull already in flight") and surfaced
    // a FALSE "fail" auto event on the sync dot. Skip silently instead.
    if (reconcileInFlight || pushInFlight || pullInFlight) return;

    reconcileInFlight = true;
    roundLock(function () {
      emitAutoEvent("start", reason);
      return pull()
        .then(function () {
          if (isDirty()) {
            return push();          // user changes OR merge convergence OR held-ground divergence
          }
          return { ok: true };
        })
        .then(function () {
          reconcileInFlight = false;
          emitAutoEvent("done", reason);
        })
        .catch(function (err) {
          reconcileInFlight = false;
          // SY-L2: the reason used to vanish here — a background
          // failure showed only a red dot, with nothing in the console.
          try { console.warn("orOS sync: auto sync (" + reason + ") failed:", err); } catch (e) {}
          emitAutoEvent("fail", reason, err);
        });
    }, function () {
      reconcileInFlight = false;
      busyElsewhere();
    });
  }

  // SY-W1 (single apps, 2026-10-14): orOS and a single app ("orOS
  // Notes", solo.js) — or two orOS tabs — on one device share this
  // origin's storage and each run an engine. Their automatic rounds
  // take turns through one Web Lock: a window whose turn is taken
  // skips (like an engine already in flight) and, holding unsent
  // work, tries again shortly. Correctness never depended on it (every
  // upload is conditional, SY-D1); it saves the refused uploads and
  // double downloads. No Web Locks (old browser): rounds run as before.
  var ROUND_LOCK = "oros-sync-round";
  function roundLock(run, skipped) {
    var L = navigator.locks;
    if (!L || typeof L.request !== "function") { run(); return; }
    try {
      L.request(ROUND_LOCK, { ifAvailable: true }, function (lock) {
        if (!lock) { skipped(); return null; }
        return run();
      }).catch(function () {});
    } catch (e) { run(); }
  }
  function busyElsewhere() {
    if (!isDirty() || debounceTimer) return;
    if (!isConnected() || !passphrase) return;
    debounceTimer = setTimeout(debounceFire, 3000);
  }

  // Push-only attempt (tab hide): pulling costs round-trips we may
  // not have before the tab dies — a dirty push is the only thing
  // that guarantees zero local loss at close time.
  function autoSyncAttempt(reason) {
    if (suspended) return;                      // factory reset owns the engine
    if (!isConnected() || !passphrase || !isDirty()) return;
    if (pushInFlight || reconcileInFlight) return;
    if (pullInFlight) return;   // SY5: hide-push racing a manual/interval pull
                                // → silent skip (SY-R1 doctrine), no red dot.
                                // Data is safe in localStorage; the next
                                // visible reconcile uploads it.
    if (!navigator.onLine) return;              // no wasted attempts offline

    roundLock(function () {
      if (pushInFlight || reconcileInFlight || pullInFlight) return null;
      emitAutoEvent("start", reason);
      return push()
        .then(function () { emitAutoEvent("done", reason); })
        .catch(function (err)  {
          try { console.warn("orOS sync: auto sync (" + reason + ") failed:", err); } catch (e) {}
          emitAutoEvent("fail", reason, err);
        });
    }, function () {});   // the window holding the turn sends this origin's data
  }

  function emitAutoEvent(kind, detail, err) {
    autoListeners.forEach(function (fn) {
      try { fn(kind, detail, err); } catch (e) {}
    });
  }

  function getIntervalMinutes() {
    var v = parseInt(localStorage.getItem(INTERVAL_KEY) || "3", 10);
    return isNaN(v) ? 3 : v;
  }

  function setIntervalMinutes(minutes) {
    localStorage.setItem(INTERVAL_KEY, String(minutes));
    scheduleAutoInterval();          // applies immediately, no reboot
  }

  var autoTimerId = null;
  function scheduleAutoInterval() {
    if (autoTimerId) { clearInterval(autoTimerId); autoTimerId = null; }
    var mins = getIntervalMinutes();
    if (mins <= 0) return;            // Off: no periodic attempts
    autoTimerId = setInterval(function () { reconcile("interval"); },
                              mins * 60 * 1000);
  }

  // TRANSFER-1 wave 5: whichever orOS is open removes Transfer folders
  // whose time has passed, at most once an hour (one list call).
  function dropSweep() {
    try {
      if (!cloudDrop.available() || !navigator.onLine) return;
      var last = +localStorage.getItem(DROP_SWEEP_KEY) || 0;
      if (Date.now() - last < 3600000) return;
      localStorage.setItem(DROP_SWEEP_KEY, String(Date.now()));
      cloudDrop.sweep().catch(function () {});
    } catch (e) {}
  }

  function startAutoEngine() {
    scheduleAutoInterval();
    setTimeout(dropSweep, 60000);
    setInterval(dropSweep, 15 * 60000);

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "hidden") {
        // Last reliable moment before tab death — push-only, silently
        autoSyncAttempt("hide");
      } else {
        // Coming BACK to this device: catch up what changed elsewhere
        // while we were away. (Multi-device liveness — v0.7.)
        reconcile("visible");
      }
    });

    // v0.8: connectivity returned — reconcile IMMEDIATELY. Before
    // this, an offline→online transition could only be caught by the
    // interval (up to 3 idle minutes) or a tab toggle — meanwhile
    // edits made offline sat unsafe (boot/visible apply paths ran
    // with them still unpushed). Now the moment the browser fires
    // "online", pull→guard→push runs: offline edits are either
    // uploaded as the new truth (clean guard path) or parked with
    // the local held diverged (guard path) — never wiped. In-flight
    // guards make this safe against any overlap with other triggers.
    window.addEventListener("online", function () {
      reconcile("online");
    });
  }
  
    // ---------- Factory reset (cloud wipe + revoke) ----------
  // suspendEngine(): freezes timers + entry gates. Idempotent.
  function suspendEngine() {
    suspended = true;
    if (autoTimerId) { clearInterval(autoTimerId); autoTimerId = null; }
    if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
  }

  // wipeEverything(): CLOUD-FIRST nuclear reset. Order is critical:
  //   1. suspend (nothing new can fire)
  //   2. wait out any in-flight push/reconcile (bounded 3s)
  //   3. with the passphrase: the blob becomes a RESET signal (SOS-1),
  //      so another device asks before it fills the cloud again;
  //      without it (or when the signal cannot be written) the blob is
  //      deleted as before
  //   4. DELETE every other orOS file (backups, /vault, /transfer)
  //   5. REVOKE this device's sign-in at the provider, unless it is
  //      shared with a paired browser (PAIR-1: that one must still see
  //      the signal)
  //   6. disconnect() locally (tokens, account cache, passphrase)
  // Resolves { wiped: n, revoked: bool, signalled: bool } even when not
  // connected ({ wiped: 0 }) — the caller proceeds with the local wipe.
  function wipeEverything() {
    return closeCloud("reset");
  }

  // Shared by the factory reset and SOS. kind: "reset" | "sos".
  function closeCloud(kind) {
    suspendEngine();

    // Bounded wait: an in-flight push MUST land before we delete,
    // or it would recreate the file after us. If it somehow exceeds
    // 3s, we proceed anyway — the revoke below kills its token after.
    function waitFlight(msLeft) {
      // SY9: a MANUAL pull in flight is engine business too — its
      // applyPayload microtasks could land BETWEEN the localStorage
      // sweep and the reload, writing oros-* keys back AFTER the
      // wipe (factoryResetPending cleans IndexedDB only — those
      // leftovers would survive the reset). Bounded by the same 3s
      // cap; a stuck pull costs at most 3s of patience.
      if (!pushInFlight && !reconcileInFlight && !pullInFlight) return Promise.resolve();
      if (msLeft <= 0) return Promise.resolve();
      return new Promise(function (r) {
        setTimeout(function () { r(waitFlight(msLeft - 150)); }, 150);
      });
    }

    return waitFlight(3000).then(function () {
      if (!isConnected()) return { wiped: 0, revoked: false, signalled: false };

      var wiped = 0, signalled = false;
      var mark = passphrase ? putSignal(kind).then(function () { return true; }, function () { return false; })
                            : Promise.resolve(false);
      return mark
        .then(function (ok) {
          signalled = ok;
          return provider.wipeAll(ok);
        })
        .then(function (n) {
          wiped = n;
          return ownRevoke(provider.revoke);
        })
        .then(function (revoked) {
          disconnect();
          return { wiped: wiped, revoked: revoked, signalled: signalled };
        });
    });
  }

  // ---------- SOS-1: SOS and reset signals ----------
  // An SOS (Settings › System, Bible SOS-1) or a factory reset leaves
  // a SIGNAL where the blob was:
  //   { "ver": "oros-signal", "sig": { kind, n, iter, salt, iv, data } }
  // kind "sos" | "reset" and n (ms, the signal's time) are in clear;
  // data seals { sig: kind, n } with the passphrase, so only someone
  // who holds the passphrase can make a signal a device obeys. Older
  // bundles read ver "oros-signal" as an unsupported version: their
  // pull fails and their push guard refuses to overwrite it.
  // judgeCloud() decides on every pull and before every push:
  //   · a device that synced this cloud before the signal ("stale",
  //     staleFor) and whose passphrase opens it:
  //       sos   → the engine stops and onSignal listeners erase the
  //               device at once (the shell, sosFollow); nothing is sent;
  //       reset → nothing is sent; the person chooses in Settings ›
  //               Sync: erase this device too, or keep its data
  //               (adoptSignal) and upload it as the new cloud;
  //   · stale, passphrase does not open it → "cloud-closed": no pull,
  //     no push, nothing erased (a forged signal erases nothing);
  //   · a new device (no record, no baselines) or one whose record is
  //     as new → the signal counts as an empty cloud ("adopt"); its
  //     first push replaces exactly that revision.
  // An SOS travels on: the device that starts the cloud again keeps it
  // (SIG_KEY) and every blob it writes carries it as "sig", so a
  // device that missed the SOS still erases itself when it next syncs
  // with the old passphrase, even after the cloud was started again.
  var SIG_VER = "oros-signal";
  var SIG_KEY = "oros-sync-sos";   // { cloud, n, sig }: the newest SOS this device took over
  var cloudIsSignal = false;       // the cloudRev we hold is a signal (no backup copy of it)
  var adoptRev = null;             // a reset signal the person chose to replace (adoptSignal)
  var signalSeen = null;           // { kind, n, verified } — last signal that stopped this device
  var signalListeners = [];

  function sigShape(sg) {
    return !!(sg && typeof sg === "object" && (sg.kind === "sos" || sg.kind === "reset") &&
      typeof sg.n === "number" && sg.n > 0 && sg.n === Math.floor(sg.n) &&
      typeof sg.salt === "string" && typeof sg.iv === "string" && typeof sg.data === "string");
  }
  function envOf(text) {
    try { var o = JSON.parse(text); return (o && typeof o === "object") ? o : null; } catch (e) { return null; }
  }
  function signalOnly(env) { return !!(env && env.ver === SIG_VER && sigShape(env.sig)); }

  function sosRecord() {
    var r = readJson(SIG_KEY);
    return (r && r.cloud === cloudIdNow() && sigShape(r.sig) && r.sig.kind === "sos") ? r : null;
  }
  function noteSos(sg) {
    if (!sigShape(sg) || sg.kind !== "sos") return;
    var r = sosRecord();
    if (r && r.n >= sg.n) return;
    writeJson(SIG_KEY, { cloud: cloudIdNow(), n: sg.n, sig: sg });
  }
  // Does this device hold data from before signal n? A record for this
  // cloud decides; without one, a device that synced before does.
  function staleFor(n) {
    var r = sosRecord();
    if (r) return n > r.n;
    return Object.keys(readBaselines()).length > 0;
  }

  // SOS-1 S2: "vp" lets a reader that holds the vault key but not the
  // passphrase (orOS Drive keeps only the key) check the signal:
  // base64 HMAC-SHA-256 of "<kind>:<n>" under SHA-256("oros-signal" ||
  // raw vault key) (= Drive vault.subKey). Read from key.json before the
  // wipe removes it; no Vault, or a key file this passphrase does not
  // open, gives no vp (the signal still goes). Never rejects.
  function vaultProof(kind, n) {
    // provider.storage directly: the engine is already suspended here,
    // which storageAdapter refuses.
    return Promise.resolve(provider.storage && provider.storage.getObject(VAULT_KEY_FILE)).then(function (buf) {
      var doc = buf ? JSON.parse(new TextDecoder().decode(buf)) : null;
      var wraps = doc && Array.isArray(doc.wraps) ? doc.wraps : [];
      function openAt(i) {
        if (i >= wraps.length) return Promise.resolve(null);
        return Promise.resolve(decryptBlob(wraps[i]))
          .then(function (o) { return (o && typeof o.k === "string") ? o.k : openAt(i + 1); },
                function () { return openAt(i + 1); });
      }
      return openAt(0);
    }).then(function (k) {
      if (!k) return null;
      var raw = b64decode(k), label = new TextEncoder().encode("oros-signal");
      var mix = new Uint8Array(label.length + raw.length);
      mix.set(label, 0); mix.set(raw, label.length);
      return crypto.subtle.digest("SHA-256", mix).then(function (sk) {
        return crypto.subtle.importKey("raw", sk, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      }).then(function (hk) {
        return crypto.subtle.sign("HMAC", hk, new TextEncoder().encode(kind + ":" + n));
      }).then(b64encode);
    }).catch(function () { return null; });
  }
  function sealSignal(kind, n) {
    return Promise.all([encryptEnvelope({ sig: kind, n: n }), vaultProof(kind, n)]).then(function (r) {
      var e = r[0], sg = { kind: kind, n: n, iter: e.iter, salt: e.salt, iv: e.iv, data: e.data };
      if (typeof r[1] === "string") sg.vp = r[1];
      return sg;
    });
  }
  // true when this device's passphrase opens the signal; never rejects.
  function openSignal(sg) {
    return openEnvelope(sg).then(function (p) {
      return !!(p && p.sig === sg.kind && p.n === sg.n);
    }, function () { return false; });
  }

  // Write a signal over whatever the blob holds now (the engine is
  // suspended; another device's push in between is retried over).
  function putSignal(kind) {
    var n = Date.now();
    return sealSignal(kind, n).then(function (sg) {
      var text = JSON.stringify({ ver: SIG_VER, sig: sg });
      function attempt(i) {
        return provider.blobGet().then(function (cloud) {
          var rev = cloud.text ? cloud.rev : null;
          if (rev === undefined) throw new Error("cloud-rev-unknown");
          return provider.blobPut(text, rev);
        }).catch(function (err) {
          if (i < 3 && err && err.message === "cloud-changed") return attempt(i + 1);
          throw err;
        });
      }
      return attempt(0).then(function () { return sg; });
    });
  }

  function emitSignal(info) {
    signalListeners.forEach(function (fn) { try { fn(info); } catch (e) {} });
  }

  // env: the cloud's envelope; rev: its revision. Resolves "normal"
  // (decrypt as usual) or "adopt" (an empty cloud); rejects
  // "cloud-sos", "cloud-reset" or "cloud-closed".
  function judgeCloud(env, rev) {
    var sg = (env && sigShape(env.sig)) ? env.sig : null;
    if (!sg) return Promise.resolve("normal");
    var only = env.ver === SIG_VER;
    if (!only && sg.kind !== "sos") return Promise.resolve("normal");   // only an SOS travels on
    if (only && sg.kind === "reset" && adoptRev !== null && adoptRev === rev) return Promise.resolve("adopt");
    if (!staleFor(sg.n)) {
      if (!only) return Promise.resolve("normal");
      noteSos(sg);
      return Promise.resolve("adopt");
    }
    return openSignal(sg).then(function (ok) {
      signalSeen = { kind: sg.kind, n: sg.n, verified: ok };
      if (!ok) {
        if (only) throw new Error("cloud-closed");
        return "normal";                  // the blob's own decrypt decides
      }
      if (sg.kind === "sos") {
        suspendEngine();
        emitSignal({ kind: "sos", n: sg.n });
        throw new Error("cloud-sos");
      }
      emitSignal({ kind: "reset", n: sg.n });
      throw new Error("cloud-reset");
    });
  }

  // SOS from this device (Settings › System). The engine stops, the
  // blob becomes an SOS signal, every other orOS file in the cloud is
  // deleted and this device's own sign-in is revoked (closeCloud).
  // Needs the passphrase typed again (checked against the one in use).
  // Resolves { wiped, revoked, signalled }; not connected → { wiped: 0 }.
  function sosEverywhere(typed) {
    if (isConnected() && (passphrase === null || typed !== passphrase)) {
      return Promise.reject(new Error("wrong-passphrase"));
    }
    return closeCloud("sos");
  }

  // "Keep this device's data" after a reset signal: the next push
  // replaces the signal with this device's data.
  function adoptSignal() {
    if (!isConnected() || passphrase === null) return Promise.reject(new Error("not-connected"));
    return provider.blobGet().then(function (cloud) {
      var env = cloud.text ? envOf(cloud.text) : null;
      if (!signalOnly(env) || env.sig.kind !== "reset") return false;
      adoptRev = cloud.rev;
      signalSeen = null;
      cloudRev = undefined;
      markDirty();
      return true;
    });
  }

  // ---------- Connection lifecycle ----------
  function isConnected() {
    return provider.isConnected();
  }

  // Sign in to Dropbox (navigates away). While connected it only
  // renews the active provider's sign-in.
  function connect() {
    if (!isConnected()) useProvider("dropbox");
    return provider.connect();
  }

  // WebDAV W2: { url, user, pass, dir } → probe the server, then save
  // and switch to it. Rejects with "dav-…" (errorKey → one sentence);
  // nothing is saved on failure.
  function connectWebdav(form) {
    if (suspended)     return Promise.reject(new Error("engine-suspended"));
    if (isConnected()) return Promise.reject(new Error("dav-connected"));
    var conf;
    try { conf = davNormConf(form); } catch (e) { return Promise.reject(e); }
    var pass = String((form && form.pass) || "");
    if (!conf.user || !pass) return Promise.reject(new Error("dav-missing"));
    return davProbe(conf, pass).then(function () {
      try {
        localStorage.setItem(DAV_CONF_KEY, JSON.stringify(conf));
        localStorage.setItem(DAV_PASS_KEY, pass);
      } catch (e) {
        davDisconnect();
        throw new Error("storage-full");
      }
      davConf = conf;
      davPass = pass;
      clearPaired();
      useProvider("webdav");
      cloudRev = undefined;
      if (noteCloud(davCloudId(conf))) markDirty();
      return davAccount();
    });
  }

  // ---------- Nextcloud Login Flow v2 (WebDAV W3) ----------
  // The user signs in on their own server's page and approves orOS;
  // orOS gets an app password made for it and never sees the main
  // password. Nextcloud sends no CORS headers for these two calls, so
  // they normally need the relay (form.relay, the user's choice).
  // open(url) shows the server's page (the shell opened the window on
  // the click). cancelNextcloud() stops the waiting.
  var ncJob = null;
  function ncPost(url, body, relay) {
    var h = {};
    if (body) h["Content-Type"] = "application/x-www-form-urlencoded";
    if (relay) h["X-Oros-Target"] = url;
    return fetch(relay ? DAV_RELAY : url, {
      method: "POST", headers: h, body: body || undefined, credentials: "omit", cache: "no-store"
    }).then(function (res) {
      return relay ? davRelayed(res) : res;
    }, function (err) {
      if (err instanceof TypeError) throw new Error("network error: " + (err.message || "unknown"));
      throw err;
    });
  }
  function ncJson(res) {
    return res.json().catch(function () { throw new Error("dav-notnextcloud"); });
  }
  // Waits, or ends at once when the user cancels.
  function ncWait(job, ms) {
    return new Promise(function (r) { job.wake = r; setTimeout(r, ms); });
  }
  function ncSameOrigin(a, b) {
    try { return new URL(a).origin === new URL(b).origin; } catch (e) { return false; }
  }
  // The user id the files live under (it can differ from the login
  // name: LDAP, e-mail logins). Falls back to the login name.
  function ncUserId(conf, pass) {
    var body = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>';
    return davReq("PROPFIND", null, {
      abs: conf.url + "/remote.php/dav/", conf: conf, pass: pass, body: body,
      headers: { "Depth": "0", "Content-Type": "application/xml; charset=utf-8" }
    }).then(function (res) { return res.status === 207 ? res.text() : ""; })
      .catch(function () { return ""; })
      .then(function (xml) {
        var m = /\/principals\/users\/([^/<]+)\/?</.exec(xml || "");
        if (!m) return conf.user;
        try { return decodeURIComponent(m[1]); } catch (e) { return conf.user; }
      });
  }
  // form.move (W4): the app password then moves this device's Dropbox
  // cloud to the server (moveToWebdav) instead of connecting.
  function connectNextcloud(form, open) {
    var move = !!(form && form.move);
    if (suspended)     return Promise.reject(new Error("engine-suspended"));
    if (move ? provider !== dropboxProvider || !isConnected() : isConnected()) {
      return Promise.reject(new Error(move ? "move-not-connected" : "dav-connected"));
    }
    var conf;
    try { conf = davNormConf({ url: form && form.url, user: "-", dir: form && form.dir, relay: form && form.relay }); }
    catch (e) { return Promise.reject(e); }
    // "https://host/nextcloud/remote.php/dav/files/x" → "https://host/nextcloud"
    var server = conf.url.replace(/\/(index\.php|remote\.php)(\/.*)?$/, "");
    var relay = !!conf.relay;
    var job = { cancelled: false };
    cancelNextcloud();
    ncJob = job;
    function stop() { if (job.cancelled) throw new Error("dav-cancelled"); }
    var deadline = Date.now() + 20 * 60000;      // Nextcloud's own limit for a login token
    var every = relay ? 7000 : 3000;              // the relay allows 10 logins a minute
    var cred = null;
    return ncPost(server + "/index.php/login/v2", null, relay).catch(function (err) {
      if (/^network error/.test(err && err.message)) throw new Error("dav-unreachable");
      throw err;
    }).then(function (res) {
      if (res.status === 404) throw new Error("dav-notnextcloud");
      davOk(res, "login");
      return ncJson(res);
    }).then(function (start) {
      stop();
      var p = start && start.poll;
      if (!start || typeof start.login !== "string" || !p || typeof p.token !== "string" ||
          typeof p.endpoint !== "string" || !ncSameOrigin(p.endpoint, server) ||
          !/^https?:\/\//.test(start.login)) throw new Error("dav-notnextcloud");
      open(start.login);
      function poll() {
        stop();
        if (Date.now() > deadline) throw new Error("dav-login-expired");
        return ncPost(p.endpoint, "token=" + encodeURIComponent(p.token), relay).then(function (res) {
          if (res.status === 200) return ncJson(res);
          if (res.status !== 404 && res.status !== 429) davOk(res, "login");
          return null;                                // not approved yet
        }, function (err) {
          if (/^network error/.test(err && err.message)) return null;   // keep waiting
          throw err;
        }).then(function (got) {
          if (got) return got;
          return ncWait(job, every).then(poll);
        });
      }
      return poll();
    }).then(function (got) {
      stop();
      if (!got || typeof got.loginName !== "string" || typeof got.appPassword !== "string" ||
          !got.loginName || !got.appPassword) throw new Error("dav-notnextcloud");
      cred = got;
      var c = { url: server, user: got.loginName, relay: relay };
      return ncUserId(c, got.appPassword);
    }).then(function (uid) {
      return (move ? moveToWebdav : connectWebdav)({
        url: server + "/remote.php/dav/files/" + encodeURIComponent(uid),
        user: cred.loginName, pass: cred.appPassword, dir: form && form.dir, relay: relay
      }).catch(function (err) {
        // The new app password would stay unused on the server.
        return davReq("DELETE", null, {
          abs: server + "/ocs/v2.php/core/apppassword", headers: { "OCS-APIRequest": "true" },
          conf: { url: server, user: cred.loginName, relay: relay }, pass: cred.appPassword
        }).catch(function () {}).then(function () { throw err; });
      });
    }).then(function (acc) {
      if (ncJob === job) ncJob = null;
      return acc;
    }, function (err) {
      if (ncJob === job) ncJob = null;
      throw err;
    });
  }
  function cancelNextcloud() {
    if (!ncJob) return;
    ncJob.cancelled = true;
    if (ncJob.wake) ncJob.wake();
    ncJob = null;
  }

  // ---------- Moving to the other provider (WebDAV W4) ----------
  // Copies this orOS cloud, as it is, to the other provider: the sync
  // file and every Vault object (Drive files kept in the cloud only
  // included), byte for byte. Nothing is decrypted, so no passphrase
  // is needed and the new cloud opens with the same one. The old cloud
  // is left as it was (its backups stay there); every other device
  // moves with the same button, or connects to the new cloud.
  //   Dropbox → WebDAV: moveToWebdav(form), one call.
  //   WebDAV → Dropbox: moveToDropbox() signs in to Dropbox (the page
  //   navigates away) with MOVE_KEY set; back on boot the copy runs
  //   before the engine starts and moveDone reports it.
  // The engine lock is held for the whole copy and the Vault's calls
  // are refused as busy, so nothing new lands on the old cloud half-
  // way. The target must hold no orOS data ("move-target-used").
  var MOVE_KEY = "oros-sync-move";          // "dropbox" while signing in to move there

  // ---------- Add a browser (PAIR-1) ----------
  // A browser that came in through pairing (pair.js) shares the sign-in
  // of the device that let it in: the same Dropbox refresh token or the
  // same WebDAV app password. Revoking it would sign out every device
  // that shares it, so on both of them Disconnect (and a move to the
  // other cloud) only forgets it here. A sign-in of its own clears the
  // mark. Cancelling a shared sign-in everywhere is done at the cloud
  // (Dropbox › Connected apps, Nextcloud › Devices & sessions). PAIR_SESSION_KEY: "only for this session" — a later visit
  // without this tab's sessionStorage mark forgets the sign-in.
  var PAIRED_KEY = "oros-sync-paired";
  var PAIR_SESSION_KEY = "oros-sync-session";
  function isPaired() {
    try { return localStorage.getItem(PAIRED_KEY) === "1"; } catch (e) { return false; }
  }
  function clearPaired() {
    try { localStorage.removeItem(PAIRED_KEY); localStorage.removeItem(PAIR_SESSION_KEY); } catch (e) {}
  }
  // Revoke the sign-in this device holds, unless it shares it.
  function ownRevoke(fn) {
    return isPaired() ? Promise.resolve(false) : fn(3000);
  }

  // What a signed-in, unlocked device hands to a new browser. From
  // then on this device's sign-in is shared too: it is marked, so its
  // own Disconnect no longer signs the new browser out.
  function pairBundle() {
    if (!isConnected() || passphrase === null) return Promise.reject(new Error("pair-locked"));
    try { localStorage.setItem(PAIRED_KEY, "1"); } catch (e) {}
    if (provider === webdavProvider) {
      return Promise.resolve({ v: 1, p: "webdav", c: { url: davConf.url, user: davConf.user, dir: davConf.dir, relay: davConf.relay === true },
        s: davPass, pw: passphrase });
    }
    if (!refreshToken) return Promise.reject(new Error("pair-locked"));
    return Promise.resolve({ v: 1, p: "dropbox", r: refreshToken, a: accessToken || "", e: tokenExpiry || 0,
      acc: cachedAccount ? { email: String(cachedAccount.email || "").slice(0, 200), name: String(cachedAccount.name || "").slice(0, 200) } : null,
      pw: passphrase });
  }

  // A new browser takes a bundle. Checks its shape, saves the sign-in
  // and marks it shared; the passphrase is returned for the shell's
  // unlock (set, pull, then remember), never kept here by this call.
  // Rejects pair-connected (already signed in) or pair-bad.
  function pairAdopt(b, opts) {
    if (suspended) return Promise.reject(new Error("engine-suspended"));
    if (isConnected()) return Promise.reject(new Error("pair-connected"));
    if (!b || typeof b !== "object" || b.v !== 1) return Promise.reject(new Error("pair-bad"));
    var pw = b.pw;
    if (typeof pw !== "string" || !pw || pw.length > 1024) return Promise.reject(new Error("pair-bad"));
    var id;
    try {
      if (b.p === "dropbox") {
        if (typeof b.r !== "string" || !/^[\x21-\x7e]{8,2000}$/.test(b.r)) throw new Error("pair-bad");
        var a = (typeof b.a === "string" && /^[\x21-\x7e]{1,4000}$/.test(b.a)) ? b.a : "";
        var e = (a && typeof b.e === "number" && isFinite(b.e)) ? Math.min(b.e, Date.now() + 4 * 3600 * 1000) : 0;
        if (provider !== dropboxProvider) davDisconnect();
        localStorage.setItem("oros-db-access", a);
        localStorage.setItem("oros-db-refresh", b.r);
        localStorage.setItem("oros-db-expiry", String(e));
        if (b.acc && typeof b.acc.email === "string") {
          localStorage.setItem("oros-db-account", JSON.stringify({ email: b.acc.email.slice(0, 200), name: String(b.acc.name || "").slice(0, 200) }));
        } else localStorage.removeItem("oros-db-account");
        restoreTokens();
        id = "dropbox";
      } else if (b.p === "webdav") {
        var conf = davNormConf(b.c || {});
        if (!conf.user || typeof b.s !== "string" || !b.s || b.s.length > 1024) throw new Error("pair-bad");
        localStorage.setItem(DAV_CONF_KEY, JSON.stringify(conf));
        localStorage.setItem(DAV_PASS_KEY, b.s);
        davConf = conf;
        davPass = b.s;
        id = "webdav";
      } else throw new Error("pair-bad");
      localStorage.setItem(PAIRED_KEY, "1");
      if (opts && opts.session) {
        localStorage.setItem(PAIR_SESSION_KEY, "1");
        try { sessionStorage.setItem(PAIR_SESSION_KEY, "1"); } catch (e2) {}
      } else localStorage.removeItem(PAIR_SESSION_KEY);
    } catch (err) {
      dropboxDisconnect();
      davDisconnect();
      try { localStorage.removeItem(PAIRED_KEY); localStorage.removeItem(PAIR_SESSION_KEY); } catch (e3) {}
      var m = (err && err.message) || "";
      return Promise.reject(new Error(/^pair-|^dav-/.test(m) ? (m.indexOf("dav-") === 0 ? "pair-bad" : m) : "storage-full"));
    }
    useProvider(id);
    cloudRev = undefined;
    if (noteCloud(id === "webdav" ? davCloudId(davConf) : "dropbox")) markDirty();
    return Promise.resolve({ provider: id, pw: pw });
  }
  var moving = false;
  var moveListeners = [];
  function moveEmit(done, total) {
    moveListeners.forEach(function (fn) { try { fn({ done: done, total: total }); } catch (e) {} });
  }
  function sameBytes(a, b) {
    if (!a || !b || a.byteLength !== b.byteLength) return false;
    var x = new Uint8Array(a), y = new Uint8Array(b);
    for (var i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
  }
  // The manifest goes last: until it is there the new cloud's Vault
  // reads as empty, never as files without content. Small files are
  // read back whole; objects (content-addressed, sealed) must exist.
  function copyCloud(src, dst) {
    var text;
    return Promise.all([src.blobGet(), dst.blobGet(), dst.storage.listPrefix("")]).then(function (r) {
      if (r[1].text != null || r[2].length) throw new Error("move-target-used");
      if (r[0].text == null) throw new Error("move-empty");
      text = r[0].text;
      return src.storage.listPrefix("");
    }).then(function (list) {
      var keys = list.filter(function (k) { return k !== "manifest.json"; });
      if (list.length !== keys.length) keys.push("manifest.json");
      var total = keys.length + 1, done = 0;
      moveEmit(0, total);
      return keys.reduce(function (chain, k) {
        return chain.then(function () {
          return src.storage.getObject(k).then(function (buf) {
            if (!buf) throw new Error("move-verify");
            return dst.storage.putObject(k, new Blob([buf])).then(function () {
              if (k.indexOf("/") >= 0) {
                return dst.storage.getRevision(k).then(function (rev) {
                  if (rev === null) throw new Error("move-verify");
                });
              }
              return dst.storage.getObject(k).then(function (back) {
                if (!sameBytes(buf, back)) throw new Error("move-verify");
              });
            });
          }).then(function () { moveEmit(++done, total); });
        });
      }, Promise.resolve()).then(function () {
        return dst.blobPut(text, null);
      }).then(function () {
        return dst.blobRead();
      }).then(function (back) {
        if (back !== text) throw new Error("move-verify");
        moveEmit(total, total);
        return { files: keys.length };
      });
    });
  }
  function moveBusy() {
    if (suspended) return Promise.reject(new Error("engine-suspended"));
    if (moving || pushInFlight || pullInFlight || reconcileInFlight) {
      return Promise.reject(new Error("push already in flight"));
    }
    return null;
  }
  function holdEngine(run) {
    moving = true;
    pushInFlight = true;
    return Promise.resolve().then(run).finally(function () {
      moving = false;
      pushInFlight = false;
    });
  }

  // form = the WebDAV form ({ url, user, pass, dir, relay? }). Resolves
  // the new account; on failure this device stays on Dropbox.
  function moveToWebdav(form) {
    var busy = moveBusy();
    if (busy) return busy;
    if (provider !== dropboxProvider || !isConnected()) return Promise.reject(new Error("move-not-connected"));
    var conf;
    try { conf = davNormConf(form); } catch (e) { return Promise.reject(e); }
    var pass = String((form && form.pass) || "");
    if (!conf.user || !pass) return Promise.reject(new Error("dav-missing"));
    return holdEngine(function () {
      return davProbe(conf, pass).then(function () {
        davConf = conf;
        davPass = pass;
        return copyCloud(dropboxProvider, webdavProvider);
      }).then(function () {
        try {
          localStorage.setItem(DAV_CONF_KEY, JSON.stringify(conf));
          localStorage.setItem(DAV_PASS_KEY, pass);
        } catch (e) {
          throw new Error("storage-full");
        }
        return ownRevoke(dropboxRevoke);
      }).then(function () {
        dropboxDisconnect();
        clearPaired();
        useProvider("webdav");
        cloudRev = undefined;
        if (noteCloud(davCloudId(conf))) markDirty();
        return davAccount();
      }).catch(function (err) {
        if (provider !== webdavProvider) davDisconnect();
        throw err;
      });
    });
  }

  function moveToDropbox() {
    var busy = moveBusy();
    if (busy) return busy;
    if (provider !== webdavProvider || !isConnected()) return Promise.reject(new Error("move-not-connected"));
    try { localStorage.setItem(MOVE_KEY, "dropbox"); } catch (e) { return Promise.reject(new Error("storage-full")); }
    return dropboxProvider.connect();
  }

  // Back from the Dropbox sign-in that moveToDropbox() started. A
  // failed copy forgets the new Dropbox sign-in: the device stays on
  // WebDAV as it was. Resolves null (nothing to do), { moved } or
  // { error } (errorKey turns it into one sentence).
  function finishMoveToDropbox() {
    var want = null;
    try { want = localStorage.getItem(MOVE_KEY); localStorage.removeItem(MOVE_KEY); } catch (e) {}
    if (want !== "dropbox") return Promise.resolve(null);
    if (suspended || provider !== webdavProvider || !davConf || !dropboxProvider.isConnected()) {
      return Promise.resolve(null);                // the sign-in did not finish
    }
    return holdEngine(function () {
      return copyCloud(webdavProvider, dropboxProvider);
    }).then(function () {
      return ownRevoke(davRevoke).then(function () {
        davDisconnect();
        clearPaired();
        useProvider("dropbox");
        cloudRev = undefined;
        if (noteCloud("dropbox")) markDirty();
        return { moved: "dropbox" };
      });
    }, function (err) {
      return dropboxRevoke(3000).then(function () {
        dropboxDisconnect();
        return { error: err };
      });
    });
  }

  function disconnect() {
    provider.disconnect();
    clearPaired();
    useProvider("dropbox");     // the default again
    passphrase   = null;
    cloudRev     = undefined;   // SY-D1: another account = another cloud
  }

  // SEC-2 / A71a — the user's Disconnect: first ask the provider to
  // cancel this device's access (Dropbox auth/token/revoke, Nextcloud
  // deletes the app password; best effort, bounded by timeoutMs), then
  // forget everything locally. Offline: forget locally and say so.
  // Never rejects: { provider, revoked, offline }. The local clear
  // always happens, whatever the server answered.
  function disconnectRevoke(timeoutMs) {
    var id = provider.id;
    if (!isConnected()) return Promise.resolve({ provider: id, revoked: false, offline: false });
    var offline = (typeof navigator !== "undefined" && navigator.onLine === false);
    var paired = isPaired();
    var ask = (offline || paired) ? Promise.resolve(false)
                      : Promise.resolve().then(function () { return provider.revoke(timeoutMs || 5000); })
                          .catch(function () { return false; });
    return ask.then(function (revoked) {
      disconnect();
      return { provider: id, revoked: !!revoked, offline: offline, paired: paired };
    });
  }

  // Extended unlock: setPassphrase(pw, remember)
  // remember=true seals pw into the device vault (opt-in per device).
  function setPassphrase(pw, remember) {
    passphrase = pw;
    if (remember) {
      sealPassphrase(pw).catch(function (err) {
        console.warn("orOS sync: vault seal failed:", err);
      });
    }
  }

  // Boot-time: unseal from vault if present (call before startAutoEngine)
  function unlockFromVault() {
    if (passphrase) return Promise.resolve(true);
    return unsealPassphrase()
      .then(function (pw) {
        if (pw) { passphrase = pw; return true; }
        return false;
      });
  }

  function hasDeviceVault() {
    return !!localStorage.getItem(VAULT_KEY);
  }

  // Screen lock (lock.js): "Forgot your PIN?" asks for the sync
  // passphrase. → true / false, or null when it cannot be told here
  // (not connected, offline, empty cloud). This device's copy first
  // (in memory, else the device vault); otherwise the cloud blob is
  // downloaded and decrypted with `pw` and NOTHING is applied. The
  // session passphrase is never changed by a check.
  function checkPassphrase(pw) {
    if (typeof pw !== "string" || !pw) return Promise.resolve(false);
    if (passphrase !== null) return Promise.resolve(pw === passphrase);
    return unsealPassphrase().catch(function () { return null; }).then(function (known) {
      if (known) return pw === known;
      if (!isConnected()) return null;
      return provider.blobGet().then(function (cloud) {
        if (!cloud || !cloud.text) return null;           // an empty cloud proves nothing
        return withPass(pw, function () { return decryptBlob(cloud.text); })
          .then(function () { return true; }, function (err) {
            var name = (err && err.name) || "", msg = (err && err.message) || "";
            return (name === "OperationError" || /OperationError/.test(msg)) ? false : null;
          });
      });
    }).catch(function () { return null; });
  }

  function clearDevice() {
    passphrase = null;
    return clearVault();
  }
  
  function getWVEpoch() {
    var v = parseInt(localStorage.getItem("oros-sync-pw-epoch") || "0", 10);
    return isNaN(v) ? 0 : v;
  }

  // ---------- Boot sequence ----------
  dropboxProvider.restore();
  webdavProvider.restore();
  provider = pickProvider();

  // PAIR-1: "only for this session" ended with its tab.
  (function () {
    var only = false, alive = false;
    try { only = localStorage.getItem(PAIR_SESSION_KEY) === "1"; } catch (e) {}
    try { alive = sessionStorage.getItem(PAIR_SESSION_KEY) === "1"; } catch (e) {}
    if (only && !alive) {
      disconnect();
      clearVault();
    }
  })();

  // Hydrate persisted slice proxies BEFORE any pull/push can fire —
  // this is what makes app slices travel while apps are closed. And
  // since v0.8 their applies run through the divergence guard: a
  // proxy whose local content diverged (unpushed offline work) never
  // loses it to a remote blob.
  purgeRetired();
  packCarryNow();                           // SY-Z
  hydratePersistedSlices();
  seedRescueSeen();                         // SY-HOLD: rescue copies from before the guard are old news

  // Only Dropbox signs in through a redirect; landing back from it
  // makes Dropbox this device's provider.
  var redirectHandled = dropboxProvider.handleRedirect().then(function (ok) {
    var moveTo = null;
    try { moveTo = localStorage.getItem(MOVE_KEY); } catch (e) {}
    if (ok && moveTo === "dropbox" && provider === webdavProvider) return ok;   // W4: finishMoveToDropbox()
    if (ok) {
      if (provider !== dropboxProvider) davDisconnect();
      clearPaired();
      useProvider("dropbox");
      if (noteCloud("dropbox")) markDirty();
    }
    return ok;
  });

  // W4: a move to Dropbox finishes before the engine starts.
  var moveDone = redirectHandled.then(finishMoveToDropbox);

  // Vault unlock chain: after redirect handling settles, unseal + auto-engine
  var vaultUnlocked = moveDone.then(function () {
    return unlockFromVault().then(function (ok) {
      // Start auto engine only when we can actually sync
      startAutoEngine();
      if (isConnected() && passphrase) reconcile("boot");
      return ok;
    });
  });

  // ---------- Public API ----------
  // SY-Z: the mailbox for code outside the engine (it may be packed).
  // carryPeek(name) → a copy of that app's mailbox entry, or null.
  function carryPeek(name) {
    var c = readCarry();
    return c && c[name] !== undefined ? c[name] : null;
  }
  // carryDrop(name): removes one entry (shell v2 legacy clean-up).
  function carryDrop(name) {
    var c = readCarry();
    if (!c || c[name] === undefined) return;
    delete c[name];
    storeCarry(c);
  }
  // carrySizes() → { stored, apps: { name: characters of its JSON } }:
  // stored = characters the mailbox takes in localStorage.
  function carrySizes() {
    var raw = null, out = { stored: 0, apps: {} };
    try { raw = localStorage.getItem(CARRY_KEY); } catch (e) { raw = null; }
    if (!raw) return out;
    out.stored = raw.length;
    var c = readCarry();
    if (c) Object.keys(c).forEach(function (name) {
      try { out.apps[name] = JSON.stringify(c[name]).length; } catch (e) { out.apps[name] = 0; }
    });
    return out;
  }

  window.orosSync = {
    carryPeek:          carryPeek,        // SY-Z
    carryDrop:          carryDrop,
    carryAdopt:         carryAdopt,       // SY-CA: (storageKey) the mailbox copy of an app never opened here → its key
    carrySizes:         carrySizes,
    freeCaches:         freeDeviceCaches,   // SY-ROOM S2: the shell at 95%
    _lz:                { pack: lzPack, unpack: lzUnpack },   // tests
    // Lifecycle
    connect:            connect,
    connectWebdav:      connectWebdav,    // WebDAV W2: ({ url, user, pass, dir, relay? })
    connectNextcloud:   connectNextcloud, // WebDAV W3: ({ url, dir, relay? }, open(loginUrl))
    cancelNextcloud:    cancelNextcloud,
    moveToWebdav:       moveToWebdav,     // WebDAV W4: Dropbox → WebDAV (the WebDAV form)
    moveToDropbox:      moveToDropbox,    // WebDAV W4: WebDAV → Dropbox (signs in, navigates away)
    moveDone:           moveDone,         // promise: null | { moved } | { error }
    onMove:             function (fn) { if (typeof fn === "function") moveListeners.push(fn); },
    getProvider:        function () { return provider.id; },
    // SPACE-1: Settings › Sync › Space in the cloud. → { used, total, free }
    // bytes (total/free null = no limit reported) or null = not reported.
    cloudSpace:         function () {
      if (!isConnected() || typeof provider.space !== "function") return Promise.resolve(null);
      return provider.space();
    },
    disconnect:         disconnect,
    disconnectRevoke:   disconnectRevoke, // SEC-2: revoke at the provider, then forget locally (PAIR-1: a shared sign-in only locally)
    pairBundle:         pairBundle,       // PAIR-1: the sign-in + passphrase for a new browser
    pairAdopt:          pairAdopt,        // PAIR-1: (bundle, { session }) → { provider, pw }
    isPaired:           isPaired,
    isConnected:         isConnected,
    getUserInfo:        function () { return provider.account(); },
    redirectHandled:    redirectHandled,
    leftForSolo:        function () { return soloLeft; },   // the sign-in goes on in a single app
    vaultUnlocked:      vaultUnlocked,    // promise<bool>: true if auto-unlocked

    // Data
    pull:               pull,
    push:               push,
    reconcile:          reconcile,        // pull→guard→push (UI may call)
    wipeEverything:     wipeEverything,   // factory reset: reset signal + cloud wipe + revoke
    sosEverywhere:      sosEverywhere,    // SOS-1: (typed passphrase) SOS signal + cloud wipe + own revoke
    adoptSignal:        adoptSignal,      // SOS-1: keep this device's data over a reset signal
    cloudSignal:        function () { return signalSeen ? { kind: signalSeen.kind, n: signalSeen.n, verified: signalSeen.verified } : null; },
    onSignal:           function (fn) { if (typeof fn === "function") signalListeners.push(fn); },
    suspendEngine:      suspendEngine,

    // Local rescue backup (plaintext, unencrypted)
    exportData: function () {
      var payload = collectPayload();
      payload.meta = {
        ver: BLOB_VERSION,
        exportedAt: new Date().toISOString()
      };
      return JSON.stringify(payload, null, 2);
    },

    // Imports pass through the SAME guarded/merge-aware paths as a
    // cloud pull (applyPayload → applySlice): a merge-capable app
    // converges with the backup's content; a mergeless app applies
    // it only when local is clean/empty — a stale rescue file can no
    // longer clobber newer local work.
    importData: function (jsonText) {
      var payload = JSON.parse(jsonText);   // throws on invalid JSON
      if (!payload || typeof payload !== "object" ||
          (!payload.shell && !payload.apps)) {
        throw new Error("bad backup file");
      }
      holdApplying = true;                  // SY-HOLD: the person's own file still lands
      importApplying = true;                // SY-IMP
      var applied;
      try { applied = applyPayload(payload); } finally { holdApplying = false; importApplying = false; }
      markDirty();   // imported result must reach the cloud
      return applied;
    },

    // BK-E: optional encrypted backup files (Settings › Backups).
    backupKey:          backupKey,        // (pw, salt?, it?) → { key, s, it }
    sealBackup:         sealBackup,       // (text, { key, s, it }) → sealed text
    backupSealed:       backupSealed,     // (text) → enc part | null (plain file)
    openBackup:         openBackup,       // (text, pw) → plain text; "backup-pass" on a wrong one

    // Passphrase / vault
    setPassphrase:      setPassphrase,    // (pw, remember?) — remember = seal to device
    hasPassphrase:     function () { return passphrase !== null; },
    isPassphrase:      function (pw) { return passphrase !== null && typeof pw === "string" && pw === passphrase; },   // SOS-1: typed again
    forgetPassphrase:  function () { passphrase = null; },   // session only
    clearDevice:       clearDevice,      // forget + wipe device vault
    forgetSealed:      clearVault,       // Sensitive work: drop the remembered copy, keep the session
    passShort:         function () { return passphrase !== null && String(passphrase).length < 16; },
    hasDeviceVault:    hasDeviceVault,
    checkPassphrase:   checkPassphrase,  // (pw) → true | false | null (lock.js)

    // App integration
    registerSlice:     registerSlice,    // (name, get, set, storageKey?, merge?)
    importWaiting:     function () { return Object.keys(readImports()).sort(); },   // SY-IMP: apps an import waits for
    markDirty:         markDirty,        // apps call this on data change
    adoptKey:          adoptKey,         // SY-AD: (storageKey) data written for an app not opened here
    getIntervalMinutes: getIntervalMinutes,
    // SY-D3: names of closed apps whose local changes wait for a
    // merge (the shell turns each into one notice that opens the app).
    getDeferred:        deferredNames,
    // SY-HOLD: apps whose copy here is held back from the cloud after
    // they could not read their data. heldSlices() → [{ name, why
    // ("rescue"|"fell"), at, was, now, cloud }]; releaseHeld(name,
    // "cloud"|"device") → { ok, reopen?, reason? }; onHeld(fn(list)).
    heldSlices:         heldList,
    releaseHeld:        releaseHeld,
    onHeld:             function (fn) { if (typeof fn === "function") holdListeners.push(fn); },
    // MERGE-NOTE (Σ4): apps whose merge threw, so they do not sync now
    // (both copies are kept). brokenMerges() → [{ name, at, msg }];
    // onMergeBroken(fn(list)) when one joins the list.
    brokenMerges:       brokenMerges,
    onMergeBroken:      function (fn) { if (typeof fn === "function") mergeListeners.push(fn); },
    setIntervalMinutes: setIntervalMinutes,
    isDirty:           isDirty,

    // Auto-sync feedback (optional, for UI status pulse)
    onAutoSync:         function (fn) { if (typeof fn === "function") autoListeners.push(fn); },
    // A37: fn(names) when a pull or import could not write some slices
    // (the browser's storage is full, or an app's setter threw).
    onApplyFailed:      function (fn) { if (typeof fn === "function") applyFailListeners.push(fn); },

    // A43: cloud backups and restore (rollback for every device).
    listBackups:        listBackups,      // → [{ name, size, at }] newest first
    restoreBackup:      restoreBackup,    // (name, oldPass?) → { ok, applied, failed, epoch }
    // fn(text, reason) → Promise<bool>: stores a local rescue copy.
    setRescueSink:      function (fn) { rescueSink = (typeof fn === "function") ? fn : null; },
    // fn({ here, from, rescued, failed }) after a restore landed here.
    onRestored:         function (fn) { if (typeof fn === "function") restoreListeners.push(fn); },

    // Engine kick (manual triggers from shell, e.g. after manual unlock)
    kickAutoEngine:     function () {
      if (isConnected() && passphrase) {
        reconcile("kick");
      }
    },

    // TRANSFER-1 wave 4: orOS Transfer's "send through my Dropbox".
    // Only the Dropbox provider, only under /transfer/<id>/ in the
    // app folder (outside /vault: the vault, its clean-up and orOS
    // Drive never see it). Transfer uploads ciphertext only.
    cloudDrop: cloudDrop,
    gateDrop: gateDrop,
    storage: storageAdapter,
    vaultCrypto: {
      sha256Hex:    sha256Hex,     // ArrayBuffer → hex digest (content addressing)
      encryptBytes: encryptBytes,  // ArrayBuffer → sealed ArrayBuffer envelope
      decryptBytes: decryptBytes, // sealed envelope → plaintext ArrayBuffer
      encryptJson:  encryptBlob,   // object → sealed JSON string (manifest)
      decryptJson:  decryptBlob    // sealed JSON string → object
    },

          // Error mapping
  errorKey: function (err) {
      var msg = (err && err.message) || "";
      var name = (err && err.name) || "";
      if (msg === "not-connected")  return "sync.err.notconnected";
      if (msg === "no-passphrase")  return "sync.err.nopass";
      if (msg === "wrong-passphrase") return "sync.err.passphrase";
      // TR-R3 / SY-R3: healthy refusals (SP2 engine locks, factory
      // reset suspension) are NOT failures — an honest "busy" message
      // replaces the misleading generic "sync failed".
      if (/already in flight/.test(msg)) return "sync.err.busy";
      // SY-D1: other devices kept pushing through every retry round —
      // nothing was uploaded, nothing is lost, the next attempt wins.
      if (msg === "cloud-changed")      return "sync.err.busy";
      if (msg === "vault-key-rewrap-failed") return "sync.err.generic";
      if (msg === "engine-suspended")   return "sync.err.suspended";
      if (msg === "storage-full")       return "sync.err.storage";   // SY-Q1
      if (/^restore-/.test(msg))        return "sync.err." + msg;    // A43
      if (msg === "cloud-sos" || msg === "cloud-reset" || msg === "cloud-closed") return "sync.err." + msg;   // SOS-1
      if (/blob version/.test(msg)) return "sync.err.version";
      if (/^dav-/.test(msg))          return "sync.err." + msg;     // WebDAV W2 connect reasons
      if (/^move-/.test(msg))         return "sync.err." + msg;     // WebDAV W4 move reasons
      if (/^auth failed/.test(msg))   return "sync.err.auth";
      if (/token|401|400/.test(msg)) return "sync.err.auth";
      if (name === "OperationError" || /OperationError/.test(msg)) return "sync.err.passphrase";
      return "sync.err.generic";
    },

    // v0.9 — CHANGE PASSPHRASE
    changePassphrase: function (oldPw, newPw, remember) {
      if (!oldPw || !newPw) {
        return Promise.reject(new Error("both passwords required"));
      }
      if (!isConnected()) {
        return Promise.reject(new Error("not-connected"));
      }
      if (suspended) {
        return Promise.reject(new Error("engine-suspended"));
      }
      if (pushInFlight || reconcileInFlight) {
        return Promise.reject(new Error("push already in flight"));
      }
      // SY8: mirror of the SP2/SY5 race family — a MANUAL pull in
      // flight keeps decrypting with whatever `passphrase` holds at
      // each await point, and changePassphrase flips that variable
      // mid-flight (passphrase = oldPw … = newPw). The racing pull
      // can then fail decryption with a PROVEN-good passphrase →
      // spurious OperationError → the misleading "passphrase changed
      // on another device" dialog right as the change succeeds.
      // Reject with the honest busy — errorKey maps it to
      // sync.err.busy; the retry is one click away.
      if (pullInFlight) {
        return Promise.reject(new Error("pull already in flight"));
      }
      pushInFlight = true;   // cp holds the engine lock for its whole
                             // flight — no concurrent push may encrypt
                             // with the mid-transition passphrase.

      // SY-D1: the blob is fetched WITH its revision and re-uploaded
      // conditionally — a push from another device between this
      // download and the re-encrypted upload is refused instead of
      // being silently replaced by the older content.
      var cpRev;
      return provider.blobGet()
        .then(function (cloud) {
          // Empty cloud → text null: fall through to the empty-cloud
          // branch BELOW. setPassphrase + markDirty happen there,
          // exactly once (a duplicate setPassphrase would run TWO
          // concurrent sealPassphrase() chains — on a first-ever vault
          // the race can leave a vault that can never unseal).
          cpRev = cloud.rev;
          return cloud.text;
        })
        .then(function (blobText) {
          if (!blobText) {
            cloudRev = null;            // SY-D1: known-empty cloud
            // VD-KEY: a vault key may exist even without a blob.
            return vaultRewrapBegin(oldPw, newPw).then(function (finishVault) {
              return finishVault();
            }).then(function () {
            setPassphrase(newPw, remember);
            // SY2: symmetrical with the non-empty path — the local
            // passphrase changed, so the local epoch advances. If a
            // second device ever pushes a cloud blob carrying the
            // OLD epoch, decryptBlob's mismatch check stays honest.
            localStorage.setItem("oros-sync-pw-epoch", String(getWVEpoch() + 1));
            markDirty();
            return { ok: true, changed: true };
            });
          }
          var cpBlob = JSON.parse(blobText);
          if (signalOnly(cpBlob)) throw new Error("cloud-closed");   // SOS-1: no data to re-lock
          var cpRounds = blobRounds(cpBlob);       // A70
          var salt = b64decode(cpBlob.salt);
          var iv   = b64decode(cpBlob.iv);
          var data = b64decode(cpBlob.data);

          // Verify with the TYPED old passphrase — NEVER the
          // in-memory one. A vault-unlocked device must still prove
          // knowledge of the old passphrase before it may re-lock
          // the cloud with a new one.
          var prevPass = passphrase;
          passphrase = oldPw;
          return deriveKey(salt, cpRounds).then(function (key) {
            return crypto.subtle.decrypt(
              { name: "AES-GCM", iv: iv },
              key,
              data
            ).then(function (plain) {
              // Success — old passphrase correct
              var payload = JSON.parse(new TextDecoder().decode(plain));
              
              // Increment pwEpoch
              if (!payload.meta) payload.meta = {};
              payload.meta.pwEpoch = (payload.meta.pwEpoch || 0) + 1;

              // Now re-encrypt with new passphrase. Backup the
              // OLD-encrypted blob first: it is the only recovery
              // path if the new passphrase is ever forgotten while
              // the old one is remembered (zero-knowledge = no
              // backdoor). Mirrors push()'s overwrite-with-net rule.
              // VD-KEY: first make the vault key openable by BOTH
              // passphrases (or abort with nothing changed)…
              return vaultRewrapBegin(oldPw, newPw).then(function (finishVault) {
              passphrase = newPw;
              return encryptBlob(payload).then(function (encrypted) {
                if (cpRev === undefined) throw new Error("cloud-rev-unknown");
                return backupExistingRemote().then(function () {
                  return provider.blobPut(encrypted, cpRev);
                })
                  .then(function () {
                    // SY-D1: the cloud now holds the OLD remote content
                    // re-encrypted — not necessarily what this device
                    // last applied. Unknown → the next push pulls first.
                    cloudRev = undefined;
                    setPassphrase(newPw, remember);
                    // SY7: the blob just uploaded is encrypted with
                    // the passphrase now in memory — arm the trust
                    // window so the next push skips the redundant
                    // download+decrypt proof (same contract as the
                    // pull success path).
                    lastSuccessfulPullAt = Date.now();
                    // Deliberately NO clearDirty(): the re-encrypted
                    // blob is the OLD remote content, not this
                    // device's local state. If local had unsynced
                    // edits, the dirty flag must survive so the
                    // next reconcile pushes them (encrypted with the
                    // new passphrase — setPassphrase ran above).
                    // Update local vault epoch
                    localStorage.setItem("oros-sync-pw-epoch", String(payload.meta.pwEpoch));
                    // …and only now, with the blob safely under the
                    // new passphrase, drop the old wrap.
                    return finishVault().then(function () {
                      return { ok: true, changed: true };
                    });
                  });
              });
              });   // vaultRewrapBegin
            }).catch(function (err) {
              // Either the old passphrase was wrong (OperationError)
              // or the upload failed — either way the cloud blob is
              // UNCHANGED, so the in-memory passphrase must be
              // restored to the one that actually decrypts the cloud.
              passphrase = prevPass;
              var isDecryptFail = err && err.name === "OperationError";
              throw new Error(isDecryptFail ? "wrong-passphrase"
                                             : (err && err.message) || "change failed");
            });
          });
        })
        .catch(function (err) {
          if (err.message === "wrong-passphrase") {
            console.error("orOS sync: wrong old passphrase");
          }
          throw err;
        })
        .finally(function () {
          pushInFlight = false;   // released on EVERY exit path
        });
    }
  };
})();