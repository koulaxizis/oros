-- orOS Tune audition for REAPER (orOS Studio, TU-HEAR)
-- MIT License. https://useoros.online · Part of orOS Studio.
--
-- Hear a note as soon as you move it, so you can tune by ear: the same
-- "Hear while dragging" as Studio's Tune view. Run it once (it stays on,
-- its toolbar button lights up); run it again to turn it off.
--
-- While it is on, move or change a note in the MIDI editor and, a moment
-- after you stop, REAPER plays the project from just before that note to
-- just after it, then puts the edit cursor back where it was. With MIDI
-- notes that drive a pitch correction (NULL Pitch Correction with Target
-- = MIDI), you hear the voice already tuned to where you put the note,
-- with the rest of the song around it. A note longer than 2.5 s plays its
-- first 2.5 s.
--
-- It never plays while you are playing or recording (with the loop on you
-- already hear every change). Nothing is written: no project change, no
-- undo point, no file, no setting. REAPER 6.37 or later; no extension.

local PRE, POST, REST, LONGEST = 0.12, 0.15, 0.15, 2.5

local take, hash, snap = nil, nil, {}
local pending, pendAt = nil, 0           -- note index to play, time of the last change
local stopAt, backTo = nil, nil          -- while our own short play runs

local function notesOf(tk)
  local t, i = {}, 0
  while true do
    local ok, sel, _, sp, ep, _, pitch = reaper.MIDI_GetNote(tk, i)
    if not ok then break end
    t[#t + 1] = { sel = sel, s = sp, e = ep, p = pitch }
    i = i + 1
  end
  return t
end

-- the note that changed: a selected one whose pitch, start or end moved,
-- else the first selected one (a note added or removed changes the count)
local function changed(old, new)
  if #old == #new then
    for i = 1, #new do
      local a, b = old[i], new[i]
      if b.sel and (a.p ~= b.p or a.s ~= b.s or a.e ~= b.e) then return i - 1 end
    end
    for i = 1, #new do
      local a, b = old[i], new[i]
      if a.p ~= b.p or a.s ~= b.s or a.e ~= b.e then return i - 1 end
    end
  end
  for i = 1, #new do if new[i].sel then return i - 1 end end
  return nil
end

local function playing() return reaper.GetPlayState() & 5 ~= 0 end   -- 1 play, 4 record

local function endOurs()
  if stopAt then
    reaper.OnStopButton()
    if backTo then reaper.SetEditCurPos(backTo, false, false) end
  end
  stopAt, backTo = nil, nil
end

local function play(tk, idx)
  local ok, _, _, sp, ep = reaper.MIDI_GetNote(tk, idx)
  if not ok then return end
  local a = reaper.MIDI_GetProjTimeFromPPQPos(tk, sp)
  local b = math.min(reaper.MIDI_GetProjTimeFromPPQPos(tk, ep), a + LONGEST)
  if stopAt then endOurs() end
  backTo = reaper.GetCursorPosition()
  reaper.SetEditCurPos(math.max(0, a - PRE), false, false)
  reaper.OnPlayButton()
  stopAt = b + POST
end

local function loop()
  local now = reaper.time_precise()
  local ed = reaper.MIDIEditor_GetActive()
  local tk = ed and reaper.MIDIEditor_GetTake(ed) or nil
  if tk and not reaper.ValidatePtr(tk, "MediaItem_Take*") then tk = nil end
  if tk ~= take then
    take, hash, pending = tk, nil, nil
    if tk then
      local _, h = reaper.MIDI_GetHash(tk, true, "")
      hash, snap = h, notesOf(tk)
    end
  elseif tk then
    local _, h = reaper.MIDI_GetHash(tk, true, "")
    if h ~= hash then
      local new = notesOf(tk)
      local i = changed(snap, new)
      hash, snap = h, new
      if i then pending, pendAt = i, now end
    end
  end

  if stopAt then
    if reaper.GetPlayState() & 1 == 0 then stopAt, backTo = nil, nil      -- stopped by hand
    elseif reaper.GetPlayPosition() >= stopAt then endOurs() end
  end

  if pending and now - pendAt >= REST and take then
    if stopAt or not playing() then play(take, pending) end
    pending = nil
  end
  reaper.defer(loop)
end

local function toggle(on)
  local _, _, sec, cmd = reaper.get_action_context()
  if reaper.set_action_options then reaper.set_action_options(on and (1 | 4) or 8) end
  reaper.SetToggleCommandState(sec, cmd, on and 1 or 0)
  reaper.RefreshToolbar2(sec, cmd)
end

toggle(true)
reaper.atexit(function () endOurs(); toggle(false) end)
loop()
