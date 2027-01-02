-- {what the script has now, what it becomes}: each text has to be there exactly once
return {
	LeagueSetup = {
		{[[-- ===== requests from the panel =====
local lastCall = {}]], [[-- ===== SCHEDULED GAMES: see ServerScriptService.LeagueSetup.ScheduledGames =====
local Sched = {actions = {}}
if not workspace:GetAttribute("TeamFacility") then -- (if it breaks, this panel works as it did before)
	local ok, err = pcall(function()
		local mod = require(script:WaitForChild("ScheduledGames", 10))
		mod.start({folder = folder, Link = require(SSS:WaitForChild("ArenaReport", 10):WaitForChild("VenueLink", 10)), teamList = teamList, teamOf = teamOf, move = move,
			setManager = setManager, addLog = addLog, canStart = canStart, beginCountdown = beginCountdown, clearReady = clearReady, director = director,
			hasFranchise = function(key) return Franchises.get(key) ~= nil end,
			setSeason = function(name)
				if not table.find(SEASONS, name) then
					table.insert(SEASONS, 1, name)
					folder:SetAttribute("Seasons", table.concat(SEASONS, ","))
				end
				folder:SetAttribute("Season", name)
			end})
		Sched = mod
	end)
	if not ok then warn("[LeagueSetup] scheduled games are off: " .. tostring(err)) end
end

-- ===== requests from the panel =====
local lastCall = {}]]},
		{[[	if not acc then return {ok = false, err = "You don't have access to League Game Setup"} end
]], [[	if type(action) == "string" and Sched.actions[action] then return Sched.actions[action](p, acc, a) end -- (checks who may itself)
	if not acc then return {ok = false, err = "You don't have access to League Game Setup"} end
]]},
		{[[		move(target, b)
]], [[		move(target, b)
		if Sched.movedByHand then Sched.movedByHand(target, b) end
]]},
		{[[		setManager(a, target, p)
]], [[		setManager(a, target, p)
		if Sched.managerByHand then Sched.managerByHand(a, target) end
]]},
		{[[			if STUDIO_TEST or teamOf(p) == "Refs" or managerSide(p) or (d.scrimmage and acc == "admin") then cancelCountdown(p.Name) return]],
			[[			if STUDIO_TEST or teamOf(p) == "Refs" or managerSide(p) or (d.scrimmage and acc == "admin") then cancelCountdown(p.Name) if Sched.cancelled then Sched.cancelled() end return]]},
		{[[			addLog(p.Name .. ": " .. (last ~= "" and last or "none") .. " -> " .. (now ~= "" and now or "none") .. " (not by this panel)")
]], [[			addLog(p.Name .. ": " .. (last ~= "" and last or "none") .. " -> " .. (now ~= "" and now or "none") .. " (not by this panel)")
			if Sched.movedByCommand and folder:GetAttribute("LeagueState") == "setup" then Sched.movedByCommand(p, last, now) end -- an admin command
]]},
	},
	Client = {
		{[[local TABS = {{"players", "PLAYERS"},]], [[local TABS = {{"sched", "SCHEDULE"}, {"players", "PLAYERS"},]]},
		{[[local TW = (IW - 4 * 4) / 5
]], [[if workspace:GetAttribute("TeamFacility") then table.remove(TABS, 1) end -- (a team facility has no scheduled games)
local TW = (IW - (#TABS - 1) * 4) / #TABS
]]},
		{[[-- ===== EDIT LOGS tab =====
]], [[-- ===== SCHEDULE tab: the league's games. LOAD sets everything up here, GO takes you to the game's own server =====
local drawSched
if pages.sched then
	local CP = pages.sched
	local now = new("Frame", {Name = "Loaded", Size = UDim2.fromOffset(IW, 50), BackgroundColor3 = DARK2}, CP)
	corner(now, 5)
	local nowHead = label({Position = UDim2.fromOffset(8, 6), Size = UDim2.fromOffset(IW - 230, 15), Text = "", TextColor3 = YEL, TextXAlignment = Enum.TextXAlignment.Left}, now)
	nowHead.FontFace = ITALIC
	local nowInfo = label({Position = UDim2.fromOffset(8, 27), Size = UDim2.fromOffset(IW - 230, 14), Text = "", TextColor3 = GREY, Font = Enum.Font.GothamBold, TextScaled = false, TextSize = 11,
		TextXAlignment = Enum.TextXAlignment.Left, TextTruncate = Enum.TextTruncate.AtEnd}, now)
	local auto = btn("", {Name = "AutoStart", Position = UDim2.fromOffset(IW - 214, 12), Size = UDim2.fromOffset(132, 26)}, now)
	local off = btn("UNLOAD", {Name = "Unload", Position = UDim2.fromOffset(IW - 76, 12), Size = UDim2.fromOffset(68, 26), BackgroundColor3 = DARK, TextColor3 = WHT}, now)
	local rows = new("ScrollingFrame", {Name = "Games", Position = UDim2.fromOffset(0, 56), Size = UDim2.fromOffset(IW, PH - 61 - 56), BackgroundTransparency = 1, BorderSizePixel = 0, ScrollBarThickness = 4,
		ScrollBarImageColor3 = YEL, CanvasSize = UDim2.new(), AutomaticCanvasSize = Enum.AutomaticSize.Y}, CP)
	new("UIListLayout", {Padding = UDim.new(0, 4), SortOrder = Enum.SortOrder.LayoutOrder}, rows)
	local games, asked, asking, words = {}, -math.huge, false, "Looking up the schedule..."
	local function when(ms) return DateTime.fromUnixTimestampMillis(ms):FormatLocalTime("ddd MMM D, LT", "en-us") end
	local function act(...)
		local res = call(...)
		if res and res.ok then setStatus(res.msg or "Done", true) end
		drawSched()
	end
	local shown
	local function drawRows()
		local id, free = folder:GetAttribute("ScheduleGameId") or "", folder:GetAttribute("LeagueState") == "setup" and not folder:GetAttribute("Scrimmage")
		local key = id .. tostring(free) .. tostring(access) .. words
		for _, g in ipairs(games) do key ..= g.id .. g.at .. g.away.name .. g.home.name end
		if key == shown then return end
		shown = key
		for _, c in ipairs(rows:GetChildren()) do if not c:IsA("UIListLayout") then c:Destroy() end end
		if #games == 0 then
			label({Size = UDim2.new(1, -8, 0, 40), Text = words, TextColor3 = GREY, Font = Enum.Font.GothamBold, TextScaled = false, TextSize = 12, TextWrapped = true}, rows)
		end
		for i, g in ipairs(games) do
			local row = new("Frame", {Name = "Game" .. i, LayoutOrder = i, Size = UDim2.new(1, -8, 0, 40), BackgroundColor3 = (g.id == id) and C(52, 48, 28) or DARK2}, rows)
			corner(row, 5)
			local t = label({Position = UDim2.fromOffset(8, 5), Size = UDim2.new(1, -190, 0, 15), Text = g.away.name .. "  at  " .. g.home.name, TextScaled = false, TextSize = 12, TextXAlignment = Enum.TextXAlignment.Left,
				TextTruncate = Enum.TextTruncate.AtEnd}, row)
			t.FontFace = HEAVY
			label({Position = UDim2.fromOffset(8, 22), Size = UDim2.new(1, -190, 0, 13), Text = when(g.at) .. (g.week and ("  |  Week " .. g.week) or ""), TextColor3 = GREY, Font = Enum.Font.GothamBold, TextScaled = false,
				TextSize = 11, TextXAlignment = Enum.TextXAlignment.Left}, row)
			local go = btn("GO TO SERVER", {Name = "Go", AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -78, 0, 8), Size = UDim2.fromOffset(98, 24), BackgroundColor3 = DARK, TextColor3 = WHT}, row)
			go.Activated:Connect(function() act("schedGo", g.id) end)
			if access == "admin" then
				local here = g.id == id
				local b = btn(here and "LOADED" or "LOAD", {Name = "Load", AnchorPoint = Vector2.new(1, 0), Position = UDim2.new(1, -8, 0, 8), Size = UDim2.fromOffset(64, 24),
					BackgroundColor3 = (here or not free) and DARK or YEL, TextColor3 = (here or not free) and GREY or BLK}, row)
				b.Activated:Connect(function()
					if here then return end
					if not free then setStatus("A game is already starting or being played", false) return end
					local function load() act("schedLoad", g.id) end
					local busy = #sortedOn("Home") + #sortedOn("Away") > 0
					if busy then confirm("Load " .. g.away.name .. " at " .. g.home.name .. "? Everyone goes to their own team. Players on neither roster go to Fans.", "YES, LOAD", load) else load() end
				end)
			end
		end
	end
	drawSched = function()
		local id = folder:GetAttribute("ScheduleGameId") or ""
		local on, isAuto = id ~= "", folder:GetAttribute("ScheduleAuto") == true
		nowHead.Text = on and string.upper((folder:GetAttribute("ScheduleAway") or "") .. " at " .. (folder:GetAttribute("ScheduleHome") or "")) or "NO SCHEDULED GAME LOADED"
		nowInfo.Text = on and ("Players here: " .. (folder:GetAttribute("ScheduleAwayHere") or "") .. " and " .. (folder:GetAttribute("ScheduleHomeHere") or "") .. ". Teams fill by themselves.")
			or "LOAD one below, or set a game up on the other tabs."
		auto.Visible, off.Visible = on and access == "admin", on and access == "admin"
		auto.Text = isAuto and "AUTO START: ON" or "AUTO START: OFF"
		auto.BackgroundColor3, auto.TextColor3 = isAuto and YEL or DARK, isAuto and BLK or WHT
		drawRows()
		if asking or os.clock() - asked < 15 then return end
		asking, asked = true, os.clock()
		task.spawn(function()
			local ok, res = pcall(function() return rf:InvokeServer("schedList") end)
			asking = false
			if ok and type(res) == "table" and res.ok then
				games = res.games
				words = "No scheduled games in the next two weeks."
			else
				games, words = {}, (ok and type(res) == "table" and res.err) or "Couldn't reach the server"
			end
			drawRows()
		end)
	end
	auto.Activated:Connect(function() act("schedAuto", folder:GetAttribute("ScheduleAuto") ~= true) end)
	off.Activated:Connect(function() confirm("Unload this game? The teams stay as they are, but nobody is moved by itself anymore.", "YES, UNLOAD", function() act("schedUnload") end) end)
end

-- ===== EDIT LOGS tab =====
]]},
		{[[local current = "players"
]], [[local current = TABS[1][1]
]]},
		{[[	if t == "players" then drawPlayers() elseif]], [[	if t == "sched" then drawSched() elseif t == "players" then drawPlayers() elseif]]},
		{[[	if current == "players" and not drag then drawPlayers()
]], [[	if current == "sched" then drawSched()
	elseif current == "players" and not drag then drawPlayers()
]]},
		{[["ScrimSize", "ScrimHome", "ScrimAway", "Scrimmage"}) do]], [["ScrimSize", "ScrimHome", "ScrimAway", "Scrimmage",
	"ScheduleGameId", "ScheduleAuto", "ScheduleHome", "ScheduleAway", "ScheduleHomeHere", "ScheduleAwayHere"}) do]]},
	},
}
