-- Part 2 (on top of part 1): scrimmages use the clipboard and the bench like a league game, and can be ended or restarted.
-- {what the script has now, what it becomes}: each text has to be there exactly once
return {
	LeagueClipboard = {
		{[[local SLOTS = {"tip", "left", "right", "gk"}
local SLOT_NAME = {tip = "tip-off", left = "left", right = "right", gk = "goalkeeper"}
]], [[local SLOTS = {"tip", "left", "right", "back", "gk"}
local SLOT_NAME = {tip = "tip-off", left = "left", right = "right", back = "back", gk = "goalkeeper"}
-- the boxes in use (GoatedErik, 2027-01-02): a league game has four, a scrimmage has the chosen size plus a goalkeeper (1v1: just the one player)
local LEAGUE_SLOTS = {"tip", "left", "right", "gk"}
local SCRIM_SLOTS = {{"tip"}, {"tip", "left", "gk"}, LEAGUE_SLOTS, SLOTS}
]]},
		{[[	state[side] = {lineup = {tip = 0, left = 0, right = 0, gk = 0}, tokens]], [[	state[side] = {lineup = {tip = 0, left = 0, right = 0, back = 0, gk = 0}, tokens]]},
		{[[	active[side] = {tip = 0, left = 0, right = 0, gk = 0}
]], [[	active[side] = {tip = 0, left = 0, right = 0, back = 0, gk = 0}
]]},
		{[[	TeamSelect = true, Draft = true, PostGame = true}
]], [[	TeamSelect = true, Draft = true, PostGame = true, ScrimmageLineups = true, ScrimmageStopped = true}
]]},
		{[[local function gstate() local d = director()]], [[local function slotsNow() local s = director() and director().scrimmage return s and SCRIM_SLOTS[s.size] or LEAGUE_SLOTS end
local function gstate() local d = director()]]},
		{[[	for _, s in ipairs(SLOTS) do if state[side].lineup[s] == 0 then full = false end end
]], [[	for _, s in ipairs(slotsNow()) do if state[side].lineup[s] == 0 then full = false end end
]]},
		{[[table.concat({on.tip, on.left, on.right, on.gk}, ",")]], [[table.concat({on.tip, on.left, on.right, on.back, on.gk}, ",")]]},
		{[[	local on, want = active[side], state[side].lineup
	for _, s in ipairs(SLOTS) do
		if on[s] == 0 and want[s] == 0 then]], [[	local on, want = active[side], state[side].lineup
	for _, s in ipairs(slotsNow()) do
		if on[s] == 0 and want[s] == 0 then]]},
		{[[-- CAPTAIN SCRIMMAGE (GoatedErik, 2026-12-31): no clipboard - everyone drafted plays, nobody sits on the bench. The goalkeeper is the captain's
-- pick; if a keeper or captain leaves, a teammate takes over.
local function scrimmageStep(scrim)
	wasInGame = false
	for _, side in ipairs(SIDES) do
		for _, p in ipairs(TM.roster(side)) do setBench(p, side, false) end
	end
	if not inGame() then return end
	local changed = false
	for _, side in ipairs(SIDES) do
		local list = TM.roster(side)
		if #list > 0 and not TM.getCaptain(side) then
			TM.setCaptain(side, list[1])
			changed = true
		end
		if #list >= 2 and not TM.getKeeper(side) and not TM.voteLeader(side) then
			for i = #list, 1, -1 do
				if list[i] ~= TM.getCaptain(side) then TM.setKeeper(side, list[i]) break end
			end
		end
	end
	if changed then scrim.setManagers(TM.getCaptain("Home"), TM.getCaptain("Away")) end
end
]], [[-- SCRIMMAGE (GoatedErik, 2027-01-02): the clipboard and the bench work like in a league game, and the captains are the Team Managers.
-- If a captain leaves, a teammate takes over.
local function keepCaptains(scrim)
	if not inGame() and gstate() ~= "ScrimmageLineups" then return end
	local setup, boss, changed = RS:FindFirstChild("LeagueSetup"), {}, false
	if not setup then return end
	for _, side in ipairs(SIDES) do
		local p = playerOf(setup:GetAttribute(side .. "Manager"))
		if not p or teamOf(p) ~= side then
			p = TM.getCaptain(side)
			for _, s in ipairs(SLOTS) do p = p or playerOf(active[side][s]) end
			p = p or TM.roster(side)[1]
			changed = changed or p ~= nil
		end
		if p and not TM.getCaptain(side) then TM.setCaptain(side, p) end
		boss[side] = p
	end
	if changed then scrim.setManagers(boss.Home, boss.Away) end
end
local shownSlots = nil
local function syncSlots() -- another size, or back to a league game: the boxes that aren't there are empty
	local now = slotsNow()
	if now == shownSlots then return end
	shownSlots = now
	folder:SetAttribute("Slots", table.concat(now, ","))
	for _, side in ipairs(SIDES) do
		for _, s in ipairs(SLOTS) do
			if not table.find(now, s) then state[side].lineup[s], active[side][s], auto[side][s] = 0, 0, nil end
		end
		publishLineup(side)
		broadcast(side, "refresh", nil)
	end
end
]]},
		{[[	if scrim then scrimmageStep(scrim) return end
]], [[	syncSlots()
	if scrim then keepCaptains(scrim) end
]]},
		{[[	director().leagueLineup = active -- (owner, 2026-11-23)]], [[	director().setLineup = function(side, boxes) -- a scrimmage's first lineup (the draft's): {tip = player, ...}
		syncSlots()
		for _, s in ipairs(SLOTS) do
			state[side].lineup[s] = boxes[s] and boxes[s].UserId or 0
			active[side][s], auto[side][s] = 0, nil
		end
		publishLineup(side)
	end
	director().openClipboards = function() -- the two captains' clipboards open by themselves
		local setup = RS:FindFirstChild("LeagueSetup")
		for _, side in ipairs(SIDES) do
			local p = setup and playerOf(setup:GetAttribute(side .. "Manager"))
			if p then ev:FireClient(p, "open", nil) end
		end
	end
	director().leagueLineup = active -- (owner, 2026-11-23)]]},
		{[[canEdit = isManager(p, side), lineup]], [[canEdit = isManager(p, side), slots = slotsNow(), lineup]]},
		{[[	if (action == "setSlot" or action == "cancel") and director() and director().scrimmage then
		return {ok = false, err = "Captain scrimmage: everyone drafted plays, there's no lineup to set"}
	end
]], ""},
		{[[		if not table.find(SLOTS, a) then return]], [[		if not table.find(slotsNow(), a) then return]]},
	},
	LeagueSetup = {
		{[[	elseif action == "scrimSize" or action == "scrimCaptain" or action == "scrimStart" then
]], [[	elseif action == "scrimStop" then -- a = "end" | "restart": stops a scrimmage at any moment. Never a league game
		if acc ~= "admin" then return {ok = false, err = "Only Team Owners and Refs can stop a scrimmage"} end
		if a ~= "end" and a ~= "restart" then return {ok = false, err = "Unknown action"} end
		local d = director()
		if not d or not d.scrimmage then return {ok = false, err = "No scrimmage is being played"} end
		if d.state == "WaitingForPlayers" then -- START was pressed this very moment
			if a == "end" then cancelCountdown(p.Name) end
		else
			d.scrimStop = a
			addLog(p.Name .. ((a == "end") and " ended the scrimmage" or " restarted the scrimmage"))
		end
		return {ok = true, msg = (a == "end") and "The scrimmage is over" or "Starting the scrimmage again"}
	elseif action == "scrimSize" or action == "scrimCaptain" or action == "scrimStart" then
]]},
	},
	Main = {
		-- the goalkeeper of a scrimmage is the clipboard's GK box, so the draft's pick goes there and isn't a vote
		{[[					TM.voteFor(cap, cap, "keeper")
]], [[					if not Director.scrimmage then TM.voteFor(cap, cap, "keeper") end
]]},
		{[[					if cap then TM.voteFor(cap, pick, "keeper") end]], [[					if cap and not Director.scrimmage then TM.voteFor(cap, pick, "keeper") end]]},
		{[[	folder:SetAttribute("DR_Phase", "")
	draft = nil
]], [[	folder:SetAttribute("DR_Phase", "")
	local drafted = draft
	draft = nil
]]},
		{[[	if Director.scrimmage then for _, p in ipairs(TM.queued()) do TM.toFans(p, "not drafted") end end
]], [[	if Director.scrimmage then return Director.scrimmageTeams(drafted) end
]]},
		{[[-- captains' draft (States.Draft) fills both teams to size + 1 (a goalkeeper each). Straight to the line-up from there.
]], [[-- captains' draft (States.Draft) fills both lineups (size + a goalkeeper). Everyone left over goes on a bench.
-- (GoatedErik, 2027-01-02) Then the captains have SCRIM_LINEUP_SECONDS to change their lineup on the clipboard. From there on the
-- clipboard, the bench and the subs work like in a league game (ServerScriptService.LeagueClipboard).
local SCRIM_LINEUP_SECONDS, SCRIM_LINEUP_WAIT = 30, 120
Director.scrimmageTeams = function(drafted)
	local sides = {"Home", "Away"}
	for _, p in ipairs(draftPool()) do TM.draftTo(p, (TM.count("Home") <= TM.count("Away")) and "Home" or "Away", "scrimmage bench") end
	for _, side in ipairs(sides) do -- the first lineup: the picks, in order
		local boxes, free, used = {}, {"tip", "left", "right", "back"}, {}
		local function here(p) return p and p.Parent == Players and p.Team and p.Team.Name == side end
		local gk, list = drafted.gk[side], {}
		if here(gk) then boxes.gk, used[gk] = gk, true end
		for _, p in ipairs(drafted.order[side]) do if here(p) and not used[p] then table.insert(list, p) used[p] = true end end
		for _, p in ipairs(TM.roster(side)) do if not used[p] then table.insert(list, p) end end
		for i = 1, Director.scrimmage.size do local s = free[i] boxes[s] = table.remove(list, 1) end
		boxes.gk = boxes.gk or table.remove(list, 1)
		if Director.setLineup then Director.setLineup(side, boxes) end
	end
	Director.gameStartHold = true
	if Director.refRequested then return "RefControl" end
	return "ScrimmageLineups"
end
function States.ScrimmageLineups()
	stopPlay()
	local clip = RS:FindFirstChild("LeagueClipboard")
	local function waiting() -- the team with an empty box it could fill
		for _, side in ipairs({"Home", "Away"}) do
			if clip and not clip:GetAttribute(side .. "LineupFull") and TM.count(side) >= Config.MaxPerSide then return side end
		end
		return nil
	end
	Announcer.say("Captains: set your lineup on the clipboard. Everyone who isn't in it starts on the bench", Announcer.Colors.Goal)
	callout("info", "SET YOUR LINEUPS", "The captains pick who starts on the clipboard")
	if Director.openClipboards then Director.openClipboards() end
	local r = hold(SCRIM_LINEUP_SECONDS, function(s) return "Captains: set your lineups on the clipboard (" .. s .. "s)" end)
	if r ~= "RefControl" and waiting() then
		r = hold(SCRIM_LINEUP_WAIT, function(s) return "Waiting for " .. TeamNames.name(waiting() or "Home") .. "'s lineup (" .. s .. "s)" end, function()
			return (not waiting()) and "ready" or nil
		end) -- (still empty after that: the bench fills it)
	end
	if r == "RefControl" or Director.refRequested then return "RefControl" end
	Director.gameStartHold = true
	if rosterShort() then return "ShortHanded" end
	return "Positioning"
end
-- END / RESTART on the SCRIMMAGE tab (GoatedErik, 2027-01-02): the main loop drops whatever state the scrimmage is in and comes here.
function States.ScrimmageStopped()
	local again = Director.scrimStop == "restart"
	Director.scrimStop = nil
	stopPlay()
	freezeAll(false)
	penalty, draft = nil, nil
	OF.PenaltyShot = false
	OF.penaltyShooter = nil
	OF.clearRestriction("scrimmage stopped")
	OF.clearReturns()
	for _, p in ipairs(Players:GetPlayers()) do
		p:SetAttribute("GD_PenaltyFreeze", nil)
		local root = rootOf(p)
		if root then root.Anchored = false end
	end
	if Director.skipVote then Director.skipVote.finish() end
	for _, a in ipairs({"DR_Active", "TS_Active", "PG_Active", "GoldenGoal", "Overtime"}) do folder:SetAttribute(a, false) end
	for _, a in ipairs({"DR_Phase", "DR_Turn", "EndBoard"}) do folder:SetAttribute(a, "") end
	-- an official may have been in control
	Director.official, Director.refRequested, Director.autoRequested = false, false, false
	Director.offPrev, Director.offResume, Director.offPoss, Director.offCall, Director.offCallFor, Director.officialRef = nil, nil, nil, nil, nil, nil
	folder:SetAttribute("AutoRef", true)
	BM.PreferNewest, BM.AutoReplace, BM.IdleRescueEnabled = false, true, true
	TM.JoinsOpen = function() return true end
	Director.forcedResult, Director.leagueCancel, Director.leagueStart, Director.gameStartHold = nil, nil, nil, false
	newMatch() -- the score, the clock and the stats of this scrimmage are gone
	TM.DraftHold = true
	Announcer.say(again and "The scrimmage starts again" or "The scrimmage was ended", Announcer.Colors.Warning)
	TM.clearTeams()
	applyLeagueTeams()
	if again then return "LeagueCountdown" end -- (the same size and captains: Director.scrimmage is still there)
	return "WaitingForPlayers" -- (Director.scrimEnd puts the league settings back)
end
]]},
		{[[	scrim.setManagers(caps.Home, caps.Away) -- captains call the timeouts and vote to skip halftime
]], [[	scrim.setManagers(caps.Home, caps.Away) -- captains call the timeouts and vote to skip halftime
	scrim.Home, scrim.Away = caps.Home.UserId, caps.Away.UserId -- (RESTART: the same captains)
]]},
		{[[		for _, p in ipairs(TM.queued()) do TM.toFans(p, "not drafted") end
		Director.gameStartHold = true
]], [[		for _, p in ipairs(TM.queued()) do TM.toFans(p, "not drafted") end
		for side, p in pairs(caps) do if Director.setLineup then Director.setLineup(side, {tip = p}) end end
		Director.gameStartHold = true
]]},
		-- with a captain who can sit on the bench: a player on the field takes the tip-off or the penalty shot
		{[[		elseif captain and captain ~= keeper then
			tipTakers[t] = captain]], [[		elseif captain and captain ~= keeper and captain:GetAttribute("LeagueBench") ~= true then
			tipTakers[t] = captain]]},
		{[[		return p and p ~= shootKeeper and p.Parent == Players]], [[		return p and p ~= shootKeeper and p:GetAttribute("LeagueBench") ~= true and p.Parent == Players]]},
		{[[PreGameIntro = "Positioning"}
]], [[PreGameIntro = "Positioning", ScrimmageLineups = "Positioning"}
]]},
		{[[log("started")

local nextState = "WaitingForPlayers"
while true do
]], [[-- a scrimmage's states run where END and RESTART can stop them at any moment; every other game runs as always
local function runState(fn)
	if not Director.scrimmage then return pcall(fn) end
	local done, ok, result = false, nil, nil
	local thread = task.spawn(function()
		ok, result = pcall(fn)
		done = true
	end)
	while not done do
		if Director.scrimStop and Director.scrimmage and fn ~= States.ScrimmageStopped then
			pcall(task.cancel, thread)
			return true, "ScrimmageStopped"
		end
		task.wait()
	end
	return ok, result
end
log("started")

local nextState = "WaitingForPlayers"
while true do
]]},
		{[[	local ok, result = pcall(fn)
	if not ok then
		warn("[GameDirector] error in " .. nextState]], [[	local ok, result = runState(fn)
	if not ok then
		warn("[GameDirector] error in " .. nextState]]},
	},
	Client = {
		{[[				or enough and "The captains take turns picking everyone. Leftover players watch, and nothing counts toward the league."]],
			[[				or enough and "The captains pick their lineups and everyone else goes on a bench. They make subs on the clipboard. Nothing counts toward the league."]]},
		{[[			text, label3 = "Captain scrimmage in progress. It won't count toward the league.", "IN PROGRESS"
]], [[			text, label3 = "Scrimmage in progress. It won't count toward the league." .. (admin and " RESTART keeps the size and captains." or ""), "IN PROGRESS"
]]},
		{[[	drawScrim = function()
]], [[	local again = btn("RESTART", {Name = "RestartScrimmage", Position = UDim2.fromOffset(IW - 170, 214), Size = UDim2.fromOffset(82, 40), TextSize = 13}, CP)
	local stop = btn("END", {Name = "EndScrimmage", Position = UDim2.fromOffset(IW - 82, 214), Size = UDim2.fromOffset(82, 40), TextSize = 13, BackgroundColor3 = RED, TextColor3 = WHT}, CP)
	again.Visible, stop.Visible = false, false
	local function stopIt(how)
		local res = call("scrimStop", how)
		if res and res.ok then setStatus(res.msg or "Done", true) end
		drawScrim()
	end
	again.Activated:Connect(function() confirm("Restart the scrimmage? The score is cleared, and the same captains start again.", "YES, RESTART", function() stopIt("restart") end) end)
	stop.Activated:Connect(function() confirm("End the scrimmage now? Everyone goes back to Fans.", "YES, END IT", function() stopIt("end") end) end)
	drawScrim = function()
]]},
		{[[		go.TextColor3 = active and (red and WHT or BLK) or GREY
	end
	go.Activated:Connect(function()
		if access ~= "admin" then return end
		local res = call((folder]], [[		go.TextColor3 = active and (red and WHT or BLK) or GREY
		local canStop = on and st == "live" and admin
		go.Visible, again.Visible, stop.Visible = not canStop, canStop, canStop
	end
	go.Activated:Connect(function()
		if access ~= "admin" then return end
		local res = call((folder]]},
	},
	ClipboardUI = {
		{[[local SLOTS = {"tip", "left", "right", "gk"}
local SLOT_SPOT = {tip = {94, 113}, left = {42, 86}, right = {146, 86}, gk = {94, 20}}
]], [[local SLOTS = {"tip", "left", "right", "back", "gk"} -- (back: only in a 4v4 scrimmage)
local SLOT_SPOT = {tip = {94, 113}, left = {42, 86}, right = {146, 86}, back = {94, 74}, gk = {94, 20}}
]]},
		{[[local function canEdit() return data ~= nil and data.canEdit == true end
]], [[local function canEdit() return data ~= nil and data.canEdit == true end
local function hasSlot(s) -- a scrimmage has a box for each player on the field, so more or fewer than a league game
	if data and data.slots then return table.find(data.slots, s) ~= nil end
	return s ~= "back"
end
]]},
		{[[				if inside(slotUI[s].btn, pos) then setSlot]], [[				if hasSlot(s) and inside(slotUI[s].btn, pos) then setSlot]]},
		{[[		local u = slotUI[s]
		local p = id ~= 0]], [[		local u = slotUI[s]
		u.btn.Visible = hasSlot(s)
		local p = id ~= 0]]},
		{[[	for _, s in ipairs(SLOTS) do if (data.lineup[s] or 0) == 0 then full = false end end
]], [[	for _, s in ipairs(SLOTS) do if hasSlot(s) and (data.lineup[s] or 0) == 0 then full = false end end
]]},
		{[[	if kind == "refresh" then task.wait(0.3) refresh() return end
]], [[	if kind == "refresh" then task.wait(0.3) refresh() return end
	if kind == "open" then -- a scrimmage's captains: time to set the lineup
		task.wait(1)
		refresh()
		if canEdit() then setView("lineups") setOpen(true) end
		return
	end
]]},
	},
}
