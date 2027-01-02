-- Part 1: a 1v1 size without goalkeepers. {what the script has now, what it becomes}: each text has to be there exactly once
return {
	LeagueSetup = {
		{[[local SCRIM_SIZES = {[2] = true, [3] = true, [4] = true}
]], [[local SCRIM_SIZES = {[1] = true, [2] = true, [3] = true, [4] = true} -- 1 = 1v1 without goalkeepers, so two people can try the rules
local function scrimSide(size) return (size == 1) and 1 or size + 1 end -- players a team needs
]]},
		{[[	local need = STUDIO_TEST and 2 or 2 * (size + 1)
	if n < need]], [[	local need = STUDIO_TEST and 2 or 2 * scrimSide(size)
	if n < need]]},
		{[[	local KEYS = {"MaxPerSide", "LeagueMinPlayers",]], [[	local KEYS = {"MaxPerSide", "MinPerSide", "LeagueMinPlayers",]]},
		{[[	Config.MaxPerSide = size + 1
	if not STUDIO_TEST then Config.LeagueMinPlayers = size + 1 end
]], [[	Config.MaxPerSide = scrimSide(size)
	if size == 1 then Config.MinPerSide = 1 end
	if not STUDIO_TEST then Config.LeagueMinPlayers = scrimSide(size) end
]]},
		{[[return {ok = false, err = "Pick 2v2, 3v3 or 4v4"} end]], [[return {ok = false, err = "Pick 1v1, 2v2, 3v3 or 4v4"} end]]},
		{[[	return {ok = true, msg = "Starting - the captains draft next"}]], [[	return {ok = true, msg = (size == 1) and "Starting the 1v1" or "Starting - the captains draft next"}]]},
	},
	Main = {
		{[[(Director.scrimmage and "Captain scrimmage: the draft starts in " or "League game starts in ")]],
			[[(Director.scrimmage and (Director.scrimmage.size == 1 and "1v1 starts in " or "Captain scrimmage: the draft starts in ") or "League game starts in ")]]},
		{[[	local need = RunService:IsStudio() and 2 or 2 * (scrim.size + 1)
]], [[	local need = (RunService:IsStudio() or scrim.size == 1) and 2 or 2 * (scrim.size + 1)
]]},
		{[[	callout("info", string.format("%dv%d CAPTAIN SCRIMMAGE", scrim.size, scrim.size), caps.Home.Name .. "  vs  " .. caps.Away.Name)
	if hold(2.5, function() return "Captains: " .. caps.Home.Name .. " vs " .. caps.Away.Name end) == "RefControl" then return "RefControl" end
]], [[	callout("info", string.format((scrim.size == 1) and "%dv%d SCRIMMAGE" or "%dv%d CAPTAIN SCRIMMAGE", scrim.size, scrim.size), caps.Home.Name .. "  vs  " .. caps.Away.Name)
	if hold(2.5, function() return "Captains: " .. caps.Home.Name .. " vs " .. caps.Away.Name end) == "RefControl" then return "RefControl" end
	if scrim.size == 1 then -- 1v1: nobody to draft and no goalkeepers, so straight to the line-up (the end of States.Draft does the same)
		for _, p in ipairs(TM.queued()) do TM.toFans(p, "not drafted") end
		Director.gameStartHold = true
		if rosterShort() then return "WaitingForPlayers" end -- one of the two just left
		return "Positioning"
	end
]]},
	},
	Client = {
		{[[	local bw = (IW - 12) / 3
	for i, n in ipairs({2, 3, 4}) do
		local b = btn(n .. "v" .. n .. "  + GOALKEEPER",]], [[	local bw = (IW - 18) / 4
	for i, n in ipairs({1, 2, 3, 4}) do
		local b = btn((n == 1) and "1v1  (NO KEEPERS)" or n .. "v" .. n .. "  + KEEPER",]]},
		{[[Size = UDim2.fromOffset(bw, 30), TextSize = 13}, CP)]], [[Size = UDim2.fromOffset(bw, 30), TextSize = 11}, CP)]]},
		{[[local list, names, need = pool(), {}, 2 * (size + 1)]], [[local list, names, need = pool(), {}, (size == 1) and 2 or 2 * (size + 1)]]},
		{[[		poolHead.Text = string.format("PLAYERS IN THE DRAFT: %d  (%d NEEDED)", #list, need)]], [[		poolHead.Text = string.format((size == 1) and "PLAYERS HERE: %d  (%d NEEDED)" or "PLAYERS IN THE DRAFT: %d  (%d NEEDED)", #list, need)]]},
		{[[local text, label3, active, red = "", "START DRAFT", false, false]], [[local text, label3, active, red = "", (size == 1) and "START 1v1" or "START DRAFT", false, false]]},
		{[[= "The draft starts in " .. left .. "s.", "CANCEL", admin, true]], [[= ((size == 1) and "The 1v1 starts in " or "The draft starts in ") .. left .. "s.", "CANCEL", admin, true]]},
		{[[			text = enough and "The captains take]], [[			text = enough and (size == 1) and "The two captains play each other, with every rule on. Everyone else watches, and nothing counts toward the league."
				or enough and "The captains take]]},
	},
}
