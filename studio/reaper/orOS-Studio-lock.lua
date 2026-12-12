-- orOS Studio lock for REAPER (RPP-RT wave RT3, orOS Studio)
-- MIT License. https://useoros.online · Part of orOS Studio.
--
-- While a project is open in REAPER, this script writes
-- "<project>.rpp.oros-lock" beside the .rpp and refreshes it every minute
-- (only REAPER writes this file; Studio writes "<project>.rpp.oros-studio-lock"),
-- so orOS Studio (in the browser, through orOS Drive) opens the song
-- read-only and never writes into it while you work here. When orOS
-- Studio has the project open (its own lock is fresh), REAPER tells you
-- once, and the script does not take the project from Studio.
--
-- The lock: {"by":"reaper","device":"<computer>","name":"REAPER","at":<s>,"beat":<s>}
-- (seconds since 1970). A beat older than 5 minutes counts as closed.
-- Nothing else is written: no project, no media, no settings.
--
-- Start it once (Actions > Show action list > Load ReaScript), or let
-- "orOS Studio.lua" > "Start the lock with REAPER" add it to
-- Scripts/__startup.lua.

local BEAT, FRESH = 60, 300
local me = os.getenv("COMPUTERNAME") or os.getenv("HOSTNAME") or "REAPER"
local open, told, last = {}, {}, -1000        -- open[path] = the time it opened (s)

local function readAll(p)
  local f = io.open(p, "rb"); if not f then return nil end
  local s = f:read("*a"); f:close(); return s
end
local function esc(s) return (tostring(s):gsub('[%c"\\]', function (c) return string.format("\\u%04x", c:byte()) end)) end

-- the lock's text -> { by, device, name, beat } (or nil)
local function lockOf(s)
  if not s then return nil end
  local by = s:match('"by"%s*:%s*"(%a+)"')
  if by ~= "studio" and by ~= "reaper" then return nil end
  local beat = tonumber(s:match('"beat"%s*:%s*([%d%.]+)') or "")
  if beat and beat > 1e11 then beat = beat / 1000 end   -- Studio writes ms
  local at = tonumber(s:match('"at"%s*:%s*([%d%.]+)') or "")
  if at and at > 1e11 then at = at / 1000 end
  return { by = by, device = s:match('"device"%s*:%s*"([^"]*)"') or "",
           name = s:match('"name"%s*:%s*"([^"]*)"') or "", beat = beat, at = at,
           took = s:match('"took"%s*:%s*1') ~= nil }
end
local function fresh(l) return l and l.beat and math.abs(os.time() - l.beat) < FRESH end
local function ours(l) return l and l.by == "reaper" and l.device == me end

local function write(path)
  local f = io.open(path .. ".oros-lock", "wb"); if not f then return end
  f:write('{"by":"reaper","device":"' .. esc(me) .. '","name":"REAPER","at":' .. open[path] .. ',"beat":' .. os.time() .. '}\n')
  f:close()
end
local function release(path)
  if not path then return end
  local l = lockOf(readAll(path .. ".oros-lock"))
  if ours(l) then os.remove(path .. ".oros-lock") end
end

-- Studio's lock: its own file "<project>.rpp.oros-studio-lock", or this
-- file from an older orOS Studio. It counts when Studio opened the song
-- before REAPER did, or took it over («Take over» in Studio). A Studio that
-- opened it after REAPER (it had not seen REAPER's lock yet) gives way
-- by itself, so REAPER keeps the song and says nothing.
local function studioLock(path)
  for _, f in ipairs({ ".oros-studio-lock", ".oros-lock" }) do
    local l = lockOf(readAll(path .. f))
    if l and fresh(l) and l.by == "studio" then
      if f == ".oros-lock" or l.took or not l.at or l.at <= (open[path] or os.time()) then return l end
    end
  end
  return nil
end

local function beat(path)
  local l = studioLock(path)
  if l then
    if not told[path] then
      told[path] = true
      reaper.MB("orOS Studio has " .. path:match("[^\\/]+$") .. " open" .. (l.name ~= "" and (" (" .. l.name .. ")") or "") ..
        ".\n\nSaving here replaces what Studio writes into it. Close the song in Studio first, or save this one under another name.",
        "orOS Studio", 0)
    end
    return                                  -- Studio has it: we do not take it
  end
  told[path] = nil
  write(path)
end

-- every project tab with a saved .rpp holds its own lock
local function loop()
  local now, seen, i = reaper.time_precise(), {}, 0
  while true do
    local p, fn = reaper.EnumProjects(i, "")
    if not p then break end
    if fn ~= "" and fn:lower():match("%.rpp$") then seen[fn] = true end
    i = i + 1
  end
  local due = now - last >= BEAT
  for fn in pairs(open) do if not seen[fn] then release(fn); open[fn] = nil; told[fn] = nil end end
  for fn in pairs(seen) do if not open[fn] then open[fn] = os.time(); due = true end end
  if due then last = now; for fn in pairs(open) do beat(fn) end end
  reaper.defer(loop)
end

reaper.atexit(function () for fn in pairs(open) do release(fn) end end)
loop()
