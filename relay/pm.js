// ============================================================
// orOS relay — /pm/ (Maps: offline map packs, MAPS-CORS 2026-12-22)
// Maps cuts an offline pack out of the newest Protomaps daily build
// (build.protomaps.com/<YYYYMMDD>.pmtiles) with HTTP range requests.
// That host answers ranges without Access-Control-Allow-Origin and
// refuses the preflight, so the page cannot read them. This route hands
// one range on, for orOS's own origins only.
//
//   GET|HEAD /pm/<YYYYMMDD>.pmtiles   Range: bytes=<a>-<b>
//   OPTIONS  /pm/...                  (preflight: Range allowed)
//
// The host and file name are fixed here (8-digit date only), never taken
// from the client; one closed range of at most PM_LIMITS.rangeBytes; GET
// without cookies, redirects are errors, a 200 only for a range from
// byte 0 (cut at the asked length), a 206 must start at the asked byte; the bytes stream through (nothing stored, nothing logged).
// A gone build answers 404, other upstream trouble 502. Own per-IP count
// (a pack is a few hundred ranges) and the edge limiter RL_PM if bound.
// The orOS on the person's own computer (LOCAL_ORIGINS) uses its
// launcher's /__oros/maptiles instead, but may use this too.
// ============================================================

export const PM_LIMITS = {
  rangeBytes: 16 * 1024 * 1024,
  perMinute: 300,          // ranges per client IP (per isolate, best effort)
  timeout: 60000           // ms until the upstream answers
};
const BASE = "https://build.protomaps.com/";
const PATH_RE = /^\/pm\/(20\d{6})\.pmtiles$/;
const RANGE_RE = /^bytes=(\d{1,15})-(\d{1,15})$/;

// The asked length, 0 when the range is not allowed.
export function pmRange(v) {
  const m = RANGE_RE.exec(typeof v === "string" ? v : "");
  if (!m) return 0;
  const a = Number(m[1]), b = Number(m[2]);
  if (!(a <= b) || b - a >= PM_LIMITS.rangeBytes) return 0;
  return b - a + 1;
}
// The range's first byte (pmRange said it is allowed).
function pmStart(v) { return Number(RANGE_RE.exec(v)[1]); }

const hits = new Map();
function limited(ip, now) {
  if (!ip) return false;
  const h = hits.get(ip);
  if (!h || now - h.t > 60000) hits.set(ip, { t: now, n: 1 });
  else if (++h.n > PM_LIMITS.perMinute) return true;
  if (hits.size > 5000) hits.clear();
  return false;
}

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Range",
    "Access-Control-Expose-Headers": "Content-Range, Content-Length, ETag",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin"
  };
}
function plain(status, text, origin) {
  const h = { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (origin) Object.assign(h, cors(origin));
  return new Response(text, { status, headers: h });
}

// Cut a body at n bytes (a server that ignored the range).
function capped(body, n) {
  let left = n;
  return body.pipeThrough(new TransformStream({
    transform(chunk, ctl) {
      if (left <= 0) return;
      const c = chunk.byteLength > left ? chunk.subarray(0, left) : chunk;
      left -= c.byteLength;
      ctl.enqueue(c);
      if (left <= 0) ctl.terminate();
    }
  }));
}

// origin: an allowed orOS origin ("" when the request's is not one).
// edgeLimited(name, ip) → Promise<boolean> (core.js), may be null.
export async function handlePm(request, url, origin, ip, now, fetchFn, edgeLimited) {
  if (!origin) return plain(403, "origin not allowed", "");
  const m = PATH_RE.exec(url.pathname);
  if (!m) return plain(404, "unknown route", origin);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (request.method !== "GET" && request.method !== "HEAD") return plain(405, "method", origin);
  const range = request.headers.get("Range") || "";
  const n = pmRange(range);
  if (!n) return plain(400, "bad range", origin);
  if (limited(ip, now) || (edgeLimited && await edgeLimited("RL_PM", ip))) return plain(429, "rate", origin);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), PM_LIMITS.timeout);
  let res;
  try {
    res = await (fetchFn || ((u, o) => fetch(u, o)))(BASE + m[1] + ".pmtiles", {
      method: request.method, redirect: "manual", credentials: "omit", signal: ctl.signal,
      headers: { Range: range, "User-Agent": "orOS relay" }
    });
  } catch (e) {
    clearTimeout(timer);
    return plain(502, "upstream", origin);
  }
  clearTimeout(timer);
  if (res.status === 404 || res.status === 410) return plain(404, "gone", origin);
  if (res.status !== 206 && res.status !== 200) return plain(502, "upstream", origin);
  // A 200 (the range ignored) starts at byte 0: right only for a range
  // from 0. A 206 must start where it was asked.
  const start = pmStart(range);
  if (res.status === 200 && start !== 0) return plain(502, "upstream", origin);
  if (res.status === 206) {
    const cr = /^bytes (\d+)-\d+\//.exec(res.headers.get("Content-Range") || "");
    if (!cr || Number(cr[1]) !== start) return plain(502, "upstream", origin);
  }
  const h = Object.assign({ "Content-Type": "application/octet-stream", "Cache-Control": "no-store",
                            "X-Content-Type-Options": "nosniff" }, cors(origin));
  for (const k of ["Content-Range", "ETag", "Last-Modified"]) {
    const v = res.headers.get(k);
    if (v) h[k] = v;
  }
  if (res.status === 206 && res.headers.get("Content-Length")) h["Content-Length"] = res.headers.get("Content-Length");
  if (request.method === "HEAD" || !res.body) return new Response(null, { status: res.status, headers: h });
  return new Response(res.status === 200 ? capped(res.body, n) : res.body, { status: res.status, headers: h });
}
