// A small in-memory WebDAV server for the J5 journey (no Dropbox, no
// outside host).
// Basic auth u:p, CORS for the test origin, strong ETags that change on
// every write, If-Match / If-None-Match (412), PROPFIND depth 0/1,
// MKCOL, PUT, GET, HEAD, DELETE, COPY, MOVE. It counts every request
// per device (X-OJ-Dev is not sent by orOS, so the count is by the
// Authorization user: each profile signs in as its own user, same tree).
"use strict";
const http = require("http");
function start() {
  const files = new Map();       // "/dav/orOS/vault/x" → { body, etag, mtime }
  const dirs = new Set(["/dav", "/dav/"]);
  let etagN = 0;
  const log = [];
  const norm = (p) => decodeURIComponent(p.split("?")[0]).replace(/\/+$/, "") || "/";
  const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,HEAD,PUT,DELETE,PROPFIND,MKCOL,COPY,MOVE,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type,Depth,If-Match,If-None-Match,Destination,Overwrite,X-Oros-Target",
    "Access-Control-Expose-Headers": "ETag,DAV,Content-Length,Last-Modified" };
  const users = { ["Basic " + Buffer.from("oja:test-dav-pass").toString("base64")]: "A", ["Basic " + Buffer.from("ojb:test-dav-pass").toString("base64")]: "B2" };
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function prop(href, f, isDir) {
    return "<d:response><d:href>" + esc(encodeURI(href + (isDir ? "/" : ""))) + "</d:href><d:propstat><d:prop>" +
      (isDir ? "<d:resourcetype><d:collection/></d:resourcetype>" : "<d:resourcetype/><d:getcontentlength>" + f.body.length + "</d:getcontentlength><d:getetag>" + f.etag + "</d:getetag><d:getlastmodified>" + new Date(f.mtime).toUTCString() + "</d:getlastmodified>") +
      "</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>";
  }
  const srv = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const send = (st, b, h) => { res.writeHead(st, Object.assign({}, cors, h || {})); res.end(b || ""); };
      if (req.method === "OPTIONS") return send(204);
      const who = users[req.headers.authorization || ""];
      log.push({ dev: who || "?", m: req.method, p: req.url, t: Date.now() });
      if (!who) return send(401, "", { "WWW-Authenticate": 'Basic realm="oj"' });
      const p = norm(req.url);
      const parent = p.slice(0, p.lastIndexOf("/")) || "/";
      const f = files.get(p);
      const im = req.headers["if-match"], inm = req.headers["if-none-match"];
      switch (req.method) {
        case "PROPFIND": {
          if (!dirs.has(p) && !f) return send(404);
          let out = '<?xml version="1.0" encoding="utf-8"?><d:multistatus xmlns:d="DAV:">';
          if (f) out += prop(p, f, false);
          else {
            out += prop(p, null, true);
            if (req.headers.depth !== "0") {
              for (const d of dirs) if (d !== p && d.slice(0, d.lastIndexOf("/")) === p) out += prop(d, null, true);
              for (const [k, v] of files) if (k.slice(0, k.lastIndexOf("/")) === p) out += prop(k, v, false);
            }
          }
          return send(207, out + "</d:multistatus>", { "Content-Type": "application/xml; charset=utf-8" });
        }
        case "MKCOL":
          if (dirs.has(p)) return send(405);
          if (!dirs.has(parent)) return send(409);
          dirs.add(p); return send(201);
        case "PUT": {
          if (!dirs.has(parent)) return send(409);
          if (inm === "*" && f) return send(412);
          if (im && (!f || im !== f.etag)) return send(412);
          const nf = { body, etag: '"e' + (++etagN) + '"', mtime: Date.now() };
          files.set(p, nf); return send(f ? 204 : 201, "", { ETag: nf.etag });
        }
        case "GET": case "HEAD":
          if (!f) return send(404);
          return send(200, req.method === "GET" ? f.body : "", { ETag: f.etag, "Content-Type": "application/octet-stream", "Last-Modified": new Date(f.mtime).toUTCString() });
        case "DELETE":
          if (f) { if (im && im !== f.etag) return send(412); files.delete(p); return send(204); }
          if (dirs.has(p)) { for (const k of [...files.keys()]) if (k.startsWith(p + "/")) files.delete(k); for (const d of [...dirs]) if (d === p || d.startsWith(p + "/")) dirs.delete(d); return send(204); }
          return send(404);
        case "COPY": case "MOVE": {
          if (!f) return send(404);
          const dst = norm(new URL(req.headers.destination, "http://x").pathname);
          if (req.headers.overwrite === "F" && files.has(dst)) return send(412);
          const ex = files.has(dst);
          files.set(dst, { body: f.body, etag: '"e' + (++etagN) + '"', mtime: Date.now() });
          if (req.method === "MOVE") files.delete(p);
          return send(ex ? 204 : 201);
        }
        default: return send(405);
      }
    });
  });
  return new Promise((r) => srv.listen(0, "127.0.0.1", () => r({ srv, port: srv.address().port, files, log, close: () => srv.close() })));
}
module.exports = { start };
