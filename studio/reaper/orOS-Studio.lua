-- orOS Studio for REAPER (RPP-RT wave RT3, orOS Studio)
-- MIT License. https://useoros.online · Part of orOS Studio.
--
-- Gets the open REAPER project ready to be opened and saved by orOS
-- Studio through orOS Drive (the same .rpp in both, Studio writes only
-- what you change there). A menu, at the mouse:
--   1. Collect the project's media: every file the project uses is copied
--      into "<project folder>/Media" and the items use the copy. Missing
--      or offline files are listed by name, never skipped silently.
--      Asks first, then saves the project.
--   2. Freeze the tracks Studio cannot play: every track whose effects or
--      instrument include one that is not a NULL JSFX effect is frozen
--      with REAPER's own Freeze (its chain stays as it was, Unfreeze brings
--      it back). Studio plays the frozen audio. Asks first.
--   3. Project size: the .rpp and every media file it uses, the largest
--      first, to compare with the free space of your Dropbox.
--   4. Start the lock with REAPER: adds "orOS-Studio-lock.lua" to
--      Scripts/__startup.lua (asks first), so Studio knows when REAPER has
--      a project open.
--   5. Use this song's tunings: orOS Studio keeps a song's Scala tunings
--      (NULL JSFX Tuning User 1-8) beside its .rpp in "null_jsfx_tuning";
--      REAPER's NULL instruments read them from one folder for every
--      project (<resource path>/Data/null_jsfx_tuning). This copies the
--      song's files there (asks first; files they replace are kept in
--      "null_jsfx_tuning/before <date>"), then opens the project again
--      so the instruments read them.
--   6. Use this song's sample sets: a sample instrument orOS Studio plays
--      in a song linked to REAPER is a NULL Sample Keys set, kept beside
--      the .rpp in "null_jsfx_keys/studio" (<id>.txt and audio/<id>.wav);
--      the Sample Keys CLAP finds it as "studio/<id>.txt" in
--      <resource path>/Data/null_jsfx_keys. This copies the sets there
--      (asks first; a set already the same is skipped, files they replace
--      are kept in "null_jsfx_keys/studio/before <date>"), then opens the
--      project again so Sample Keys reads them.
-- No SWS or other extension is needed (REAPER 6.37 or later).

local function msg(s) reaper.ShowConsoleMsg(s .. "\n") end
local function ask(text) return reaper.MB(text, "orOS Studio", 1) == 1 end
local function sep() return package.config:sub(1, 1) end
local function exists(p) local f = io.open(p, "rb"); if f then f:close(); return true end; return false end
local function size(p)
  local f = io.open(p, "rb"); if not f then return nil end
  local n = f:seek("end"); f:close(); return n
end
local function mb(n) return string.format("%.1f MB", (n or 0) / 1048576) end
local function base(p) return p:match("[^\\/]+$") or p end
local function norm(p) return (p:gsub("\\", "/"):lower()) end

local proj, projfn = reaper.EnumProjects(-1, "")
if not projfn or projfn == "" then
  reaper.MB("Save the project first: orOS Studio opens a saved .rpp.", "orOS Studio", 0)
  return
end
local projdir = projfn:match("^(.*)[\\/][^\\/]+$") or ""
local S = sep()

-- every take with a file source: { take, file, parent } (parent: a section)
local function takes()
  local out = {}
  for i = 0, reaper.CountMediaItems(proj) - 1 do
    local it = reaper.GetMediaItem(proj, i)
    for k = 0, reaper.CountTakes(it) - 1 do
      local tk = reaper.GetTake(it, k)
      local src = tk and reaper.GetMediaItemTake_Source(tk)
      if src then
        local par = reaper.GetMediaSourceParent(src)
        local fn = reaper.GetMediaSourceFileName(par or src, "")
        if fn and fn ~= "" then out[#out + 1] = { take = tk, file = fn, section = par ~= nil, item = it } end
      end
    end
  end
  return out
end

local function copy(a, b)
  local i = io.open(a, "rb"); if not i then return false end
  local o = io.open(b, "wb"); if not o then i:close(); return false end
  while true do
    local c = i:read(1048576)
    if not c then break end
    o:write(c)
  end
  i:close(); o:close(); return true
end

-- 1. Collect
local function collect()
  local media = projdir .. S .. "Media"
  local list, todo, missing, sections, seen = takes(), {}, {}, {}, {}
  for _, x in ipairs(list) do
    local inside = norm(x.file):sub(1, #norm(media) + 1) == norm(media) .. "/"
    if not exists(x.file) then
      if not seen[x.file] then seen[x.file] = true; missing[#missing + 1] = base(x.file) end
    elseif not inside then
      if x.section then sections[#sections + 1] = base(x.file) else todo[#todo + 1] = x end
    end
  end
  local n = {}; for _, x in ipairs(todo) do n[x.file] = true end
  local count = 0; for _ in pairs(n) do count = count + 1 end
  local text = count .. " file(s) will be copied into\n" .. media .. "\nand the items will use the copies. The project is saved afterwards."
  if #missing > 0 then text = text .. "\n\nMissing or offline (left as they are): " .. table.concat(missing, ", ") end
  if #sections > 0 then text = text .. "\n\nInside a section (copy by hand): " .. table.concat(sections, ", ") end
  if count == 0 then reaper.MB("Every file is already in the project's Media folder." .. (#missing > 0 and ("\n\nMissing or offline: " .. table.concat(missing, ", ")) or ""), "orOS Studio", 0); return end
  if not ask(text .. "\n\nCollect now?") then return end
  reaper.RecursiveCreateDirectory(media, 0)
  local done, failed = {}, {}
  reaper.Undo_BeginBlock2(proj)
  for _, x in ipairs(todo) do
    local dst = done[x.file]
    if not dst then
      local name, ext = base(x.file):match("^(.-)(%.[^%.]*)$")
      name = name or base(x.file); ext = ext or ""
      dst = media .. S .. name .. ext
      local k = 2
      while exists(dst) and size(dst) ~= size(x.file) do dst = media .. S .. name .. " (" .. k .. ")" .. ext; k = k + 1 end
      if not exists(dst) and not copy(x.file, dst) then dst = false end
      done[x.file] = dst
    end
    if dst then
      local src = reaper.PCM_Source_CreateFromFile(dst)
      if src then reaper.SetMediaItemTake_Source(x.take, src) else failed[#failed + 1] = base(x.file) end
    else failed[#failed + 1] = base(x.file) end
  end
  reaper.Undo_EndBlock2(proj, "orOS Studio: collect the project's media", -1)
  reaper.UpdateArrange()
  reaper.Main_SaveProject(proj, false)
  local out = "Collected into " .. media .. "."
  if #failed > 0 then out = out .. "\n\nNot copied: " .. table.concat(failed, ", ") end
  if #missing > 0 then out = out .. "\n\nMissing or offline: " .. table.concat(missing, ", ") end
  reaper.MB(out, "orOS Studio", 0)
end

-- a NULL JSFX effect, as orOS Studio reads it (studio.js rppEffects)
local function isNull(ident)
  local s = (ident or ""):lower()
  return s:find("tech.nulljsfx.", 1, true) ~= nil or s:find("null[^\n]-[\\/][%w_]+%.jsfx") ~= nil
end
local function fxIdent(tr, i, rec)
  local idx = rec and (0x1000000 + i) or i
  local ok, id = reaper.TrackFX_GetNamedConfigParm(tr, idx, "fx_ident")
  if ok and id ~= "" then return id end
  local _, name = reaper.TrackFX_GetFXName(tr, idx, "")
  return name
end
local function frozen(tr)
  local _, chunk = reaper.GetTrackStateChunk(tr, "", false)
  return chunk:find("\n%s*<FREEZE") ~= nil
end
local function foreign(tr)
  local names = {}
  for i = 0, reaper.TrackFX_GetCount(tr) - 1 do
    local id = fxIdent(tr, i, false)
    if not isNull(id) then names[#names + 1] = base(id) end
  end
  for i = 0, reaper.CountTrackMediaItems(tr) - 1 do
    local it = reaper.GetTrackMediaItem(tr, i)
    for k = 0, reaper.CountTakes(it) - 1 do
      local tk = reaper.GetTake(it, k)
      for j = 0, (tk and reaper.TakeFX_GetCount(tk) or 0) - 1 do
        local ok, id = reaper.TakeFX_GetNamedConfigParm(tk, j, "fx_ident")
        if not ok or id == "" then _, id = reaper.TakeFX_GetFXName(tk, j, "") end
        if not isNull(id) then names[#names + 1] = base(id) .. " (item)" end
      end
    end
  end
  return names
end
-- REAPER's "Track: Freeze to stereo (render pre-fader, save/remove items and online FX)"
local function freezeCmd()
  local want = "freeze to stereo (render pre-fader"
  local name = (reaper.kbd_getTextFromCmd(41223, 0) or ""):lower()
  if name:find(want, 1, true) then return 41223 end
  for c = 40000, 42500 do
    if (reaper.kbd_getTextFromCmd(c, 0) or ""):lower():find(want, 1, true) then return c end
  end
  return nil
end

-- 2. Freeze
local function freeze()
  local pick, lines = {}, {}
  for i = 0, reaper.CountTracks(proj) - 1 do
    local tr = reaper.GetTrack(proj, i)
    if not frozen(tr) and reaper.GetMediaTrackInfo_Value(tr, "I_FOLDERDEPTH") < 1 then
      local f = foreign(tr)
      if #f > 0 then
        local _, nm = reaper.GetTrackName(tr)
        pick[#pick + 1] = tr; lines[#lines + 1] = nm .. ": " .. table.concat(f, ", ")
      end
    end
  end
  if #pick == 0 then reaper.MB("Every track plays in orOS Studio as it is (NULL JSFX effects only, or frozen).", "orOS Studio", 0); return end
  local cmd = freezeCmd()
  if not cmd then reaper.MB("REAPER's Freeze action was not found in this version.", "orOS Studio", 0); return end
  if not ask(#pick .. " track(s) use effects orOS Studio cannot play:\n\n" .. table.concat(lines, "\n") ..
             "\n\nFreeze them with REAPER's Freeze? Their effects stay as they are, and Unfreeze brings them back.") then return end
  reaper.Undo_BeginBlock2(proj)
  reaper.Main_OnCommand(40297, 0)          -- Track: Unselect all tracks
  for _, tr in ipairs(pick) do reaper.SetTrackSelected(tr, true) end
  reaper.Main_OnCommand(cmd, 0)
  reaper.Undo_EndBlock2(proj, "orOS Studio: freeze the tracks Studio cannot play", -1)
  reaper.Main_SaveProject(proj, false)
  reaper.MB(#pick .. " track(s) frozen and the project saved.", "orOS Studio", 0)
end

-- 3. Size
local function report()
  local files, seen, total, missing = {}, {}, size(projfn) or 0, 0
  for _, x in ipairs(takes()) do
    if not seen[x.file] then
      seen[x.file] = true
      local n = size(x.file)
      if n then files[#files + 1] = { f = x.file, n = n }; total = total + n else missing = missing + 1 end
    end
  end
  table.sort(files, function (a, b) return a.n > b.n end)
  local out = { "Project: " .. base(projfn) .. " (" .. mb(size(projfn)) .. ")", #files .. " media file(s), all together " .. mb(total) .. ".", "" }
  for i = 1, math.min(8, #files) do out[#out + 1] = mb(files[i].n) .. "  " .. base(files[i].f) end
  if missing > 0 then out[#out + 1] = "\n" .. missing .. " file(s) missing or offline." end
  out[#out + 1] = "\nThe free Dropbox plan holds 2 GB; orOS Studio compares this with your free space before the first sync."
  reaper.MB(table.concat(out, "\n"), "orOS Studio", 0)
end

-- 4. Start the lock with REAPER
local function startup()
  local me = ({ reaper.get_action_context() })[2]
  local dir = me:match("^(.*)[\\/][^\\/]+$") or ""
  local lock = dir .. S .. "orOS-Studio-lock.lua"
  if not exists(lock) then reaper.MB("orOS-Studio-lock.lua is not beside this script:\n" .. dir, "orOS Studio", 0); return end
  local st = reaper.GetResourcePath() .. S .. "Scripts" .. S .. "__startup.lua"
  local cur = ""
  local f = io.open(st, "rb"); if f then cur = f:read("*a"); f:close() end
  if cur:find("orOS-Studio-lock.lua", 1, true) then reaper.MB("The lock already starts with REAPER.", "orOS Studio", 0); return end
  if not ask("Add this line to " .. st .. "?\n\ndofile(" .. string.format("%q", lock) .. ")\n\nREAPER then starts the lock each time it opens.") then return end
  reaper.RecursiveCreateDirectory(reaper.GetResourcePath() .. S .. "Scripts", 0)
  f = io.open(st, "ab"); if not f then reaper.MB("Could not write " .. st, "orOS Studio", 0); return end
  f:write((cur ~= "" and not cur:find("\n$") and "\n" or "") .. "-- orOS Studio: the project lock (Studio knows REAPER has a project open)\n" ..
          "dofile(" .. string.format("%q", lock) .. ")\n")
  f:close()
  dofile(lock)
end

-- 5. Use this song's tunings (TUN-SONG)
local function readAll(p) local f = io.open(p, "rb"); if not f then return nil end; local s = f:read("*a"); f:close(); return s end
local function tunings()
  local src = projdir .. S .. "null_jsfx_tuning"
  local dst = reaper.GetResourcePath() .. S .. "Data" .. S .. "null_jsfx_tuning"
  local list, same = {}, 0
  for k = 1, 8 do
    local n = string.format("user-%02d.txt", k)
    local t = readAll(src .. S .. n)
    if t then
      if readAll(dst .. S .. n) == t then same = same + 1 else list[#list + 1] = n end
    end
  end
  if #list == 0 then
    reaper.MB(same > 0 and "REAPER already uses this song's tunings." or
              "This song has no tunings from orOS Studio (no null_jsfx_tuning folder beside the .rpp).", "orOS Studio", 0)
    return
  end
  if not ask("Copy this song's tunings into\n" .. dst .. "?\n\n" .. table.concat(list, ", ") ..
             "\n\nREAPER's NULL instruments read User 1-8 from there in every project. Files they replace are kept in \"before <date>\". Then the project opens again (it is saved first).") then return end
  reaper.RecursiveCreateDirectory(dst, 0)
  local keep = dst .. S .. "before " .. os.date("%Y-%m-%d %H%M%S")
  for _, n in ipairs(list) do
    if exists(dst .. S .. n) then
      reaper.RecursiveCreateDirectory(keep, 0)
      if not copy(dst .. S .. n, keep .. S .. n) then reaper.MB("Could not keep " .. n .. " in " .. keep .. ": nothing was copied.", "orOS Studio", 0); return end
    end
  end
  local bad = {}
  for _, n in ipairs(list) do if not copy(src .. S .. n, dst .. S .. n) then bad[#bad + 1] = n end end
  if #bad > 0 then reaper.MB("Could not copy: " .. table.concat(bad, ", "), "orOS Studio", 0); return end
  reaper.Main_SaveProject(proj, false)
  reaper.Main_openProject("noprompt:" .. projfn)
end

-- 6. Use this song's sample sets (STUDIO-NULL-PARITY P4)
local function list_files(dir, pat)
  local out, i = {}, 0
  reaper.EnumerateFiles(dir, -1)        -- REAPER keeps a folder's list: read it again
  while true do
    local n = reaper.EnumerateFiles(dir, i)
    if not n then break end
    if n:match(pat) then out[#out + 1] = n end
    i = i + 1
  end
  return out
end
local function samesize(a, b) local x, y = size(a), size(b); return x ~= nil and x == y end
local function sets()
  local src = projdir .. S .. "null_jsfx_keys" .. S .. "studio"
  local dst = reaper.GetResourcePath() .. S .. "Data" .. S .. "null_jsfx_keys" .. S .. "studio"
  local todo, same = {}, 0
  for _, n in ipairs(list_files(src, "^[a-z0-9][a-z0-9%-]*%.txt$")) do
    local id = n:sub(1, -5)
    local wav = "audio" .. S .. id .. ".wav"
    if exists(src .. S .. wav) then
      if readAll(src .. S .. n) == readAll(dst .. S .. n) and samesize(src .. S .. wav, dst .. S .. wav) then same = same + 1
      else todo[#todo + 1] = { map = n, wav = wav } end
    end
  end
  if #todo == 0 then
    reaper.MB(same > 0 and "REAPER already has this song's sample sets." or
              "This song has no sample sets from orOS Studio (no null_jsfx_keys/studio folder beside the .rpp).", "orOS Studio", 0)
    return
  end
  local names = {}
  for _, x in ipairs(todo) do names[#names + 1] = x.map:sub(1, -5) end
  if not ask("Copy this song's sample sets into\n" .. dst .. "?\n\n" .. table.concat(names, ", ") ..
             "\n\nNULL Sample Keys finds them there in every project. Files they replace are kept in \"before <date>\". Then the project opens again (it is saved first).") then return end
  reaper.RecursiveCreateDirectory(dst .. S .. "audio", 0)
  local keep = dst .. S .. "before " .. os.date("%Y-%m-%d %H%M%S")
  for _, x in ipairs(todo) do
    for _, f in ipairs({ x.map, x.wav }) do
      if exists(dst .. S .. f) then
        reaper.RecursiveCreateDirectory(keep .. S .. "audio", 0)
        if not copy(dst .. S .. f, keep .. S .. f) then reaper.MB("Could not keep " .. f .. " in " .. keep .. ": nothing was copied.", "orOS Studio", 0); return end
      end
    end
  end
  local bad = {}
  -- the audio first: a map there means its set is whole
  for _, x in ipairs(todo) do
    if not copy(src .. S .. x.wav, dst .. S .. x.wav) or not copy(src .. S .. x.map, dst .. S .. x.map) then bad[#bad + 1] = x.map end
  end
  if #bad > 0 then reaper.MB("Could not copy: " .. table.concat(bad, ", "), "orOS Studio", 0); return end
  reaper.Main_SaveProject(proj, false)
  reaper.Main_openProject("noprompt:" .. projfn)
end

gfx.init("orOS Studio", 0, 0, 0, reaper.GetMousePosition())
gfx.x, gfx.y = gfx.mouse_x, gfx.mouse_y
local choice = gfx.showmenu("Collect the project's media|Freeze the tracks Studio cannot play|Project size||Start the lock with REAPER||Use this song's tunings|Use this song's sample sets")
gfx.quit()
if choice == 1 then collect() elseif choice == 2 then freeze() elseif choice == 3 then report() elseif choice == 4 then startup() elseif choice == 5 then tunings() elseif choice == 6 then sets() end
