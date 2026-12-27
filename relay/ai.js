// ============================================================
// orOS relay — /ai/cf/ (Assistant: Cloudflare Workers AI, AS-CFAI)
// Workers AI's OpenAI-compatible endpoint
// (https://api.cloudflare.com/client/v4/accounts/<id>/ai/v1/chat/completions)
// refuses a browser's preflight (no CORS), so the Assistant cannot call
// it from the page. This route hands one chat request on, unchanged,
// for orOS's own origins only.
//
//   POST    /ai/cf/<account id>/chat/completions
//           Authorization: Bearer <the person's own Workers AI token>
//           Content-Type: application/json
//   OPTIONS /ai/cf/<account id>/chat/completions   (preflight)
//
// The host and path are fixed here; only the 32-hex account id comes
// from the client. The token is the person's own, used for this call
// only: never stored, logged or echoed. The body is not parsed (Workers
// Free has ~10 ms CPU): it streams through, at most AI_LIMITS.reqBytes,
// and the answer streams back (SSE or JSON), at most AI_LIMITS.resBytes.
// No cookies, redirects are errors, own per-IP count plus the edge
// limiter RL_AI when bound. The orOS on the person's own computer
// (LOCAL_ORIGINS) may use it too.
// ============================================================

export const AI_LIMITS = {
  reqBytes: 1024 * 1024,       // one chat request (history and tool schemas)
  resBytes: 8 * 1024 * 1024,   // one answer
  errBytes: 64 * 1024,         // an upstream error's body
  perMinute: 120,              // requests per client IP (per isolate, best effort)
  timeout: 120000              // ms until the upstream answers (headers)
};
const BASE = "https://api.cloudflare.com/client/v4/accounts/";
export const AI_PATH_RE = /^\/ai\/cf\/([0-9a-f]{32})\/chat\/completions$/;
const AUTH_RE = /^Bearer ([A-Za-z0-9_-]{20,200})$/;

const hits = new Map();
function limited(ip, now) {
  if (!ip) return false;
  const h = hits.get(ip);
  if (!h || now - h.t > 60000) hits.set(ip, { t: now, n: 1 });
  else if (++h.n > AI_LIMITS.perMinute) return true;
  if (hits.size > 5000) hits.clear();
  return false;
}

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin"
  };
}
// The relay's own refusals, shaped like an OpenAI-style error so the
// Assistant shows them like any other service's.
function refuse(status, msg, origin) {
  const h = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
  if (origin) Object.assign(h, cors(origin));
  return new Response(JSON.stringify({ error: { message: msg, type: "relay" } }), { status, headers: h });
}

// Cut a body at n bytes.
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

// The request body as an ArrayBuffer, or null as soon as more than max
// bytes arrived (the rest is never read).
async function readCapped(request, max) {
  if (!request.body) return new ArrayBuffer(0);
  const reader = request.body.getReader();
  const parts = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > max) { try { await reader.cancel(); } catch (e) { /* gone */ } return null; }
    parts.push(value);
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out.buffer;
}

// origin: an allowed orOS origin ("" when the request's is not one).
// edgeLimited(name, ip) → Promise<boolean> (core.js), may be null.
export async function handleAi(request, url, origin, ip, now, fetchFn, edgeLimited) {
  if (!origin) return refuse(403, "origin not allowed", "");
  const m = AI_PATH_RE.exec(url.pathname);
  if (!m || url.search) return refuse(404, "unknown route", origin);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(origin) });
  if (request.method !== "POST") return refuse(405, "method", origin);
  const a = AUTH_RE.exec(request.headers.get("Authorization") || "");
  if (!a) return refuse(401, "missing or malformed Workers AI token", origin);
  if (!/^application\/json(;|$)/i.test(request.headers.get("Content-Type") || "")) return refuse(415, "JSON only", origin);
  const len = Number(request.headers.get("Content-Length") || "0");
  if (len > AI_LIMITS.reqBytes) return refuse(413, "request too large", origin);
  if (limited(ip, now) || (edgeLimited && await edgeLimited("RL_AI", ip))) return refuse(429, "too many requests", origin);
  // Read in chunks and stop past the cap: a chunked body has no
  // Content-Length, and reading it whole could pass the isolate's memory.
  let body;
  try { body = await readCapped(request, AI_LIMITS.reqBytes); } catch (e) { return refuse(400, "unreadable body", origin); }
  if (body === null) return refuse(413, "request too large", origin);
  if (!body.byteLength) return refuse(400, "empty body", origin);
  // a JSON object, not parsed: its first non-space byte is "{"
  const head = new Uint8Array(body, 0, Math.min(64, body.byteLength));
  let i = 0;
  while (i < head.length && (head[i] === 32 || head[i] === 9 || head[i] === 10 || head[i] === 13)) i++;
  if (head[i] !== 123) return refuse(400, "a JSON object only", origin);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), AI_LIMITS.timeout);
  let res;
  try {
    res = await (fetchFn || ((u, o) => fetch(u, o)))(BASE + m[1] + "/ai/v1/chat/completions", {
      method: "POST", redirect: "manual", credentials: "omit", signal: ctl.signal, body,
      headers: { Authorization: "Bearer " + a[1], "Content-Type": "application/json", "User-Agent": "orOS relay" }
    });
  } catch (e) {
    clearTimeout(timer);
    return refuse(502, "Workers AI could not be reached", origin);
  }
  clearTimeout(timer);
  if (res.status >= 300 && res.status < 400) return refuse(502, "upstream redirect", origin);
  const type = res.headers.get("Content-Type") || "";
  const h = Object.assign({ "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }, cors(origin));
  h["Content-Type"] = /^text\/event-stream/i.test(type) ? "text/event-stream; charset=utf-8"
    : /^application\/json/i.test(type) ? "application/json; charset=utf-8" : "text/plain; charset=utf-8";
  if (!res.body) return new Response(null, { status: res.status, headers: h });
  return new Response(capped(res.body, res.ok ? AI_LIMITS.resBytes : AI_LIMITS.errBytes), { status: res.status, headers: h });
}
