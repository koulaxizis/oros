// orOS Mail relay — Cloudflare Worker entry. See relay/README.md.
import { connect } from "cloudflare:sockets";
import { handle } from "./core.js";
import { purgeShares } from "./share.js";
import { purgeShort } from "./short.js";
import { purgeForms } from "./forms.js";
import { purgeGateUploads } from "./gate.js";
import { purgeNl } from "./newsletter.js";
export { RemoteRoom } from "./remote.js";
export { PushBox } from "./push.js";
export { HouseBox } from "./house.js";
export { HookBox } from "./hook.js";
export { GateBox } from "./gate.js";

function connectFn(host, port, mode) {
  return connect({ hostname: host, port: port },
                 { secureTransport: mode === "starttls" ? "starttls" : "on", allowHalfOpen: false });
}

export default {
  fetch(request, env) {
    return handle(request, env, connectFn);
  },
  // Hourly cron (wrangler.toml [triggers]): expired share links and
  // unfinished uploads leave the database, and so do short links for
  // songs nobody opened for a year (short.js); Forms answers and forms
  // past their time (forms.js); Newsletter sign-ups nobody pulled for 90
  // days (newsletter.js).
  scheduled(event, env, ctx) {
    ctx.waitUntil(purgeShares(env, Date.now()));
    ctx.waitUntil(purgeShort(env, Date.now()));
    ctx.waitUntil(purgeForms(env, Date.now()));
    ctx.waitUntil(purgeGateUploads(env, Date.now()));   // GATE-BIG: expired uploads give their bytes back
    ctx.waitUntil(purgeNl(env, Date.now()));
  }
};
