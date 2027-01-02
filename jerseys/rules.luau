-- League jerseys follow the schedule. {what the script has now, what it becomes}: each text has to be there exactly once
return {
	LeagueSetup = {
		{[[local KIT_LABEL = {home = "Home", away = "Away", nightlights = "Alternate"}]], [[local KIT_LABEL = {home = "Home", away = "Away", nightlights = "Alternate", colorrush = "Color Rush"}]]},
		{[[local function canStart()
]], [[-- ===== LEAGUE JERSEYS (GoatedErik, 2027-01-02) =====
-- In a league game each side wears what the schedule says: home and away, unless it says otherwise (attributes JerseyHome /
-- JerseyAway). In a primetime game (attribute Primetime) a team can also pick its alternate or color rush. The season
-- "Scrimmage" is free. StarterGui.LeagueSetupUI.Client has the same rule for its menu.
local JERSEY_STYLE = {home = "home", away = "away", alternate = "nightlights", color_rush = "colorrush"}
for _, side in ipairs(SIDES) do folder:SetAttribute("Jersey" .. side, "") end
folder:SetAttribute("Primetime", false)
folder:SetAttribute("JerseysAlike", "") -- pairs of this game that are too hard to tell apart, home first: "alternate/away,home/home"
local function lookAlike(pick) -- pick = {Home = {key, kit}, Away = ...}, a side that isn't in it keeps what it has
	local words = {}
	for _, side in ipairs(SIDES) do
		local key, kit = folder:GetAttribute(side .. "Team"), folder:GetAttribute(side .. "Kit")
		if pick[side] then key, kit = pick[side].key, pick[side].kit end
		local t = teamEntry(key)
		local style = t and t.kits and t.kits[kit] and t.kits[kit][4]
		for word, s in pairs(JERSEY_STYLE) do if s == style then words[side] = word end end
	end
	if (words.Home == "home" or words.Home == "away") and (words.Away == "home" or words.Away == "away") then return false end -- (the league's own pair always goes)
	return table.find(string.split(folder:GetAttribute("JerseysAlike"), ","), tostring(words.Home) .. "/" .. tostring(words.Away)) ~= nil
end
local function leagueKits(side, t) -- the uniforms this side may wear, its own one first. nil = any
	if folder:GetAttribute("Season") == "Scrimmage" then return nil end
	local normal = math.max(1, t.default and t.default[side] or 1)
	local first, want = normal, JERSEY_STYLE[folder:GetAttribute("Jersey" .. side)]
	for i, k in ipairs(t.kits or {}) do if k[4] == want then first = i end end
	local list = {first}
	if folder:GetAttribute("Primetime") then
		for i, k in ipairs(t.kits or {}) do
			if i ~= first and (i == normal or k[4] == "nightlights" or k[4] == "colorrush") then table.insert(list, i) end
		end
	end
	return list
end
local function dressTeams(fresh) -- puts back a uniform that isn't allowed. fresh = everybody starts in their own one again
	if folder:GetAttribute("LeagueState") ~= "setup" then return end
	local changed = false
	for _, side in ipairs(SIDES) do
		local key = folder:GetAttribute(side .. "Team") or ""
		local t = key ~= "" and teamEntry(key) or nil
		if t and #(t.kits or {}) > 0 then
			local kit, list = folder:GetAttribute(side .. "Kit"), leagueKits(side, t)
			local want = kit
			if fresh or (list and not table.find(list, kit)) then want = list and list[1] or math.max(1, t.default and t.default[side] or 1) end
			if want ~= kit then
				folder:SetAttribute(side .. "Kit", want)
				addLog(side .. " jersey: " .. kitLabel(key, want))
				changed = true
			end
		end
	end
	if not changed then return end
	clearReady("the jerseys changed")
	local d = director()
	if d and d.applyLeagueTeams then task.spawn(d.applyLeagueTeams) end
end
-- The old jersey chat commands (Workspace.JerseyCommands: !home, !away and the old teams) change the shirt of whoever types
-- them. In a league game, from the moment its teams are set, a player on Home or Away gets the team's uniform straight back.
local function guard(p, char)
	local function check()
		local side = teamOf(p)
		if (side ~= "Home" and side ~= "Away") or folder:GetAttribute("Season") == "Scrimmage" or (folder:GetAttribute(side .. "Team") or "") == "" then return end
		local shirt, pants, kit = char:FindFirstChildOfClass("Shirt"), char:FindFirstChildOfClass("Pants"), TM.kitFor(side)
		if p.Character ~= char or not shirt or not pants or not kit then return end
		if shirt.ShirtTemplate ~= "rbxassetid://" .. kit.shirt or pants.PantsTemplate ~= "rbxassetid://" .. kit.pants then TM.applyKit(p) end
	end
	local function watch(c)
		if not (c:IsA("Shirt") or c:IsA("Pants")) then return end
		c:GetPropertyChangedSignal(c:IsA("Shirt") and "ShirtTemplate" or "PantsTemplate"):Connect(function() task.defer(check) end)
	end
	char.ChildAdded:Connect(watch)
	for _, c in ipairs(char:GetChildren()) do watch(c) end
end
local function guardPlayer(p)
	p.CharacterAdded:Connect(function(char) guard(p, char) end)
	if p.Character then guard(p, p.Character) end
end
Players.PlayerAdded:Connect(guardPlayer)
for _, p in ipairs(Players:GetPlayers()) do guardPlayer(p) end
local function canStart()
]]},
		{[[local function beginCountdown(by)
]], [[local function beginCountdown(by)
	dressTeams(false)
]]},
		{[[		if ls2 == "live" and was == "countdown" then clearReady(nil) end
]], [[		if ls2 == "live" and was == "countdown" then clearReady(nil) end
		if ls2 == "setup" and was == "live" then dressTeams(folder:GetAttribute("Season") == "Scrimmage") end -- (the next scrimmage starts in home and away again)
]]},
		{[[				pick[side] = {key = key, kit = kit, name = t.name}
]], [[				local list = leagueKits(side, t)
				if list and not table.find(list, kit) then
					if folder:GetAttribute(side .. "Team") == key then
						return {ok = false, err = (#list > 1) and "In a primetime game that's its league jersey or an alternate" or "League games use the schedule's jerseys. Alternates are for primetime games and scrimmages"}
					end
					kit = list[1]
				end
				pick[side] = {key = key, kit = kit, name = t.name}
]]},
		{[[		if hKey ~= "" and hKey == aKey then return {ok = false, err = "Home and Away can't be the same team"} end
]], [[		if hKey ~= "" and hKey == aKey then return {ok = false, err = "Home and Away can't be the same team"} end
		if folder:GetAttribute("Season") ~= "Scrimmage" and folder:GetAttribute("Primetime") and lookAlike(pick) then
			return {ok = false, err = "That looks too much like the other team's jersey. Pick another one"}
		end
]]},
		{[[			addLog(p.Name .. " set the season: " .. a .. " (was " .. tostring(old) .. ")")
]], [[			addLog(p.Name .. " set the season: " .. a .. " (was " .. tostring(old) .. ")")
			dressTeams(false)
]]},
		{[[			hasFranchise = function(key) return Franchises.get(key) ~= nil end,
]], [[			hasFranchise = function(key) return Franchises.get(key) ~= nil end, dressTeams = dressTeams,
]]},
	},
	ScheduledGames = {
		{[[		g.season = data.season
]], [[		g.season = data.season
		g.jerseys = type(g.jerseys) == "table" and g.jerseys or {} -- (an older league server doesn't say: home and away)
]]},
		{[[	local function publish()
		if not cur then
]], [[	local function jerseys() -- LeagueSetup holds the teams to these. Each side starts in them again when they change
		local fresh = false
		for _, side in SIDES do
			local want = cur and tostring(cur.jerseys[string.lower(side)] or "") or ""
			if folder:GetAttribute("Jersey" .. side) ~= want then folder:SetAttribute("Jersey" .. side, want) fresh = true end
		end
		folder:SetAttribute("Primetime", cur ~= nil and cur.primetime == true)
		local alike = {}
		for _, pair in cur and type(cur.alike) == "table" and cur.alike or {} do table.insert(alike, tostring(pair[1]) .. "/" .. tostring(pair[2])) end
		folder:SetAttribute("JerseysAlike", table.concat(alike, ","))
		ctx.dressTeams(fresh)
	end
	local function publish()
		jerseys()
		if not cur then
]]},
	},
	TeamManager = {
		{[[TeamManager.applyKit = applyKit
]], [[TeamManager.applyKit = applyKit
TeamManager.kitFor = kitFor -- (LeagueSetup puts a changed shirt back)
]]},
	},
	Main = { -- a color rush is used as soon as GameDirector.Jerseys has one ("colorrush")
		{[[local KIT_LABELS = {home = "Home", away = "Away", nightlights = "Night Lights"}]], [[local KIT_LABELS = {home = "Home", away = "Away", nightlights = "Night Lights", colorrush = "Color Rush"}]]},
		{[[for _, style in ipairs({"home", "away", "nightlights"}) do]], [[for _, style in ipairs({"home", "away", "nightlights", "colorrush"}) do]]},
	},
	Client = {
		{[[local KIT_LABEL = {home = "Home", away = "Away", nightlights = "Alternate"}]], [[local KIT_LABEL = {home = "Home", away = "Away", nightlights = "Alternate", colorrush = "Color Rush"}]]},
		{[[local function confirmedPick(side)
]], [[-- the uniforms a side may wear, its own one first (the same rule as ServerScriptService.LeagueSetup, which has the last word)
local JERSEY_STYLE = {home = "home", away = "away", alternate = "nightlights", color_rush = "colorrush"}
local function kitChoices(side, t)
	local normal = math.max(1, t.default and t.default[side] or 1)
	local first, list = normal, {}
	if folder:GetAttribute("Season") == "Scrimmage" then
		for i = 1, #(t.kits or {}) do table.insert(list, i) end
		return list, normal
	end
	for i, k in ipairs(t.kits or {}) do if k[4] == JERSEY_STYLE[folder:GetAttribute("Jersey" .. side)] then first = i end end
	list[1] = first
	if folder:GetAttribute("Primetime") then
		for i, k in ipairs(t.kits or {}) do
			if i ~= first and (i == normal or k[4] == "nightlights" or k[4] == "colorrush") then table.insert(list, i) end
		end
	end
	return list, first
end
local function confirmedPick(side)
]]},
		{[[		u.kitBtn.Text = (t and string.upper(kitName(t, d.kit)) or "-") .. (canEdit and t and "  \u{25BC}" or "")
		u.teamBtn.AutoButtonColor, u.kitBtn.AutoButtonColor = canEdit, canEdit
]], [[		local choices = t and #kitChoices(side, t) or 0
		u.kitBtn.Text = (t and string.upper(kitName(t, d.kit)) or "-") .. (canEdit and choices > 1 and "  \u{25BC}" or "")
		u.teamBtn.AutoButtonColor, u.kitBtn.AutoButtonColor = canEdit, canEdit and choices > 1
]]},
		{[[		u.now.Text = t and (#(t.kits or {}) .. " uniform" .. ((#(t.kits or {}) == 1) and "" or "s") .. " available") or ""
]], [[		u.now.Text = t and ((choices == 1) and "Set by the league" or choices .. " to choose from") or ""
]]},
		{[[	if note == "" and access == "manager" and anyEdit then note =]], [[	if note == "" and anyEdit and folder:GetAttribute("Season") ~= "Scrimmage" then
		note = folder:GetAttribute("Primetime") and "Primetime game: each team can also pick its alternate."
			or "League games use home and away jerseys. To pick any, set the season to Scrimmage on START GAME."
	end
	if note == "" and access == "manager" and anyEdit then note =]]},
		{[[				local def = (t.default and t.default[side]) or 1
				if def < 1 then def = 1 end
]], [[				local _, def = kitChoices(side, t)
]]},
		{[[		local opts = {}
		for i = 1, #(t.kits or {}) do
]], [[		local opts, choices = {}, kitChoices(side, t)
		if #choices < 2 then setStatus("League games use the schedule's jerseys. Alternates are for primetime games and scrimmages", false) return end
		for _, i in ipairs(choices) do
]]},
		{[["ReadyHome", "ReadyAway", "LeagueState", "CountdownEndsAt",]], [["ReadyHome", "ReadyAway", "LeagueState", "CountdownEndsAt", "JerseyHome", "JerseyAway", "Primetime",]]},
		{[[do key ..= g.id .. g.at ..]], [[do key ..= g.id .. g.at .. tostring(g.primetime) ..]]},
		{[[(g.week and ("  |  Week " .. g.week) or "")]], [[(g.week and ("  |  Week " .. g.week) or "") .. (g.primetime and "  |  Primetime" or "")]]},
	},
}
