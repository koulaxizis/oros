-- @description orOS weekly PC tests: REAPER reads what Studio wrote (Α5)
-- @version 1.0.0
-- @changelog First version (2026-12-24).
--
-- Run by run-pc-tests.ps1 in a second REAPER instance:
--   reaper.exe -newinst -nosplash check.lua
-- Opens studio.rpp from this script's folder, checks every track, effect,
-- parameter, lane, folder and send against expect.lua, saves REAPER's
-- own copy as reaper.rpp (for the way back into Studio), writes
-- report.txt (first line "ok" or "FAIL"), and quits this instance.
-- Reads and writes only this folder. No network, no other project.

local dir = debug.getinfo(1, "S").source:match("^@?(.*[\\/])") or ""
local lines, fails = {}, 0
local function say(s) lines[#lines + 1] = s end
local function fail(s) fails = fails + 1; say("FAIL " .. s) end

local function finish()
  local f = io.open(dir .. "report.txt", "w")
  if f then
    f:write((fails == 0) and "ok\n" or ("FAIL " .. fails .. "\n"))
    f:write(table.concat(lines, "\n"), "\n")
    f:close()
  end
  reaper.Main_OnCommand(40004, 0) -- File: Quit REAPER (this instance only)
end

local ok, err = pcall(function()
  local want = dofile(dir .. "expect.lua")
  say("REAPER " .. reaper.GetAppVersion())
  reaper.Main_openProject("noprompt:" .. dir .. "studio.rpp")

  local function checkFx(where, tr, i, w)
    local _, name = reaper.TrackFX_GetFXName(tr, i, "")
    if name ~= w.name then fail(where .. " fx " .. i .. ": " .. w.name .. " expected, " .. tostring(name) .. " found"); return end
    if reaper.TrackFX_GetEnabled(tr, i) ~= w.on then fail(where .. " " .. name .. ": bypass differs") end
    for _, p in ipairs(w.params) do
      local got = reaper.TrackFX_GetParamNormalized(tr, i, p.i)
      if math.abs(got - p.norm) > 1e-4 then
        fail(string.format("%s %s %s: %.6f expected, %.6f found (value %s)", where, name, p.name, p.norm, got, tostring(p.v)))
      end
    end
  end

  local master = reaper.GetMasterTrack(0)
  if reaper.TrackFX_GetCount(master) ~= #want.master then fail("master: " .. #want.master .. " effects expected, " .. reaper.TrackFX_GetCount(master) .. " found") end
  for i, w in ipairs(want.master) do checkFx("master", master, i - 1, w) end

  if reaper.CountTracks(0) ~= #want.tracks then fail(#want.tracks .. " tracks expected, " .. reaper.CountTracks(0) .. " found") end
  for ti, wt in ipairs(want.tracks) do
    local tr = reaper.GetTrack(0, ti - 1)
    if not tr then fail("track " .. ti .. " missing") else
      local _, name = reaper.GetTrackName(tr)
      local where = "track " .. ti .. " " .. wt.name
      if name ~= wt.name then fail(where .. ": named " .. name) end
      local depth = math.floor(reaper.GetMediaTrackInfo_Value(tr, "I_FOLDERDEPTH"))
      if depth ~= wt.depth then fail(where .. ": folder depth " .. wt.depth .. " expected, " .. depth .. " found") end
      if reaper.GetTrackNumSends(tr, 0) ~= wt.sends then fail(where .. ": " .. wt.sends .. " sends expected, " .. reaper.GetTrackNumSends(tr, 0) .. " found") end
      if reaper.GetTrackNumSends(tr, -1) ~= wt.receives then fail(where .. ": " .. wt.receives .. " receives expected, " .. reaper.GetTrackNumSends(tr, -1) .. " found") end
      if reaper.TrackFX_GetCount(tr) ~= #wt.fx then fail(where .. ": " .. #wt.fx .. " effects expected, " .. reaper.TrackFX_GetCount(tr) .. " found") end
      for i, w in ipairs(wt.fx) do checkFx(where, tr, i - 1, w) end
      for _, e in ipairs(wt.env) do
        local env = reaper.GetFXEnvelope(tr, e.fx, e.i, false)
        if not env then fail(where .. ": lane of fx " .. e.fx .. " parameter " .. e.i .. " missing")
        elseif reaper.CountEnvelopePoints(env) ~= e.points then
          fail(where .. ": lane of fx " .. e.fx .. " has " .. reaper.CountEnvelopePoints(env) .. " points, " .. e.points .. " expected")
        end
      end
    end
  end
  say("checked " .. #want.tracks .. " tracks and the master")
  reaper.Main_SaveProjectEx(0, dir .. "reaper.rpp", 0)
end)
if not ok then fail("script error: " .. tostring(err)) end
finish()
