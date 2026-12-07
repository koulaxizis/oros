/* orOS add-on, Passwords (PW-AF8): the offscreen page that empties the
   clipboard 30 s after a password or 2FA code was copied (Chrome, Edge,
   Brave, whose service worker has no clipboard). background.js opens
   it for one "clip-clear" and closes it again. It never receives or
   reads any text. */
"use strict";
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!m || m.t !== "clip-clear" || m.to !== "offscreen" || sender.id !== chrome.runtime.id) return false;
  const on = (ev) => { ev.clipboardData.setData("text/plain", ""); ev.preventDefault(); };
  document.addEventListener("copy", on);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) { ok = false; } finally { document.removeEventListener("copy", on); }
  reply({ ok: ok });
  return false;
});
