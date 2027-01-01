-- What GameSaves changes in the arena's own scripts: {find, replace}. Every find must be there exactly once.
local P = {}
P.Main = {
	-- the result is only sent by the server that owns the game
	{"\t\t\t\tlocal ok, err = pcall(LeagueStats.recordGame, {", "\t\t\t\tif Director.saves and not Director.saves.finish() then return end -- (GameSaves: this game was restored in another server)\n\t\t\t\tlocal ok, err = pcall(LeagueStats.recordGame, {"},
	{"\t\t\t\t\tlocal ok, err = pcall(Reporter.send, payload)", "\t\t\t\t\tif Director.saves and not Director.saves.finish() then return end -- (GameSaves, as above)\n\t\t\t\t\tlocal ok, err = pcall(Reporter.send, payload)"},
	{"log(\"started\")\n\nlocal nextState", [==[
-- ===== GAME SAVES (GoatedErik, 2027-01-01) =====
-- Saves league games while they're played and restores them (/saves, /restore): see GameDirector.GameSaves. If it's missing
-- or fails to start, the game runs exactly as before.
do
	local ok, err = pcall(function()
		require(GD.GameSaves).start({Director = Director, sb = sb, TM = TM, OF = OF, BM = BM, Config = Config, Franchises = Franchises, Announcer = Announcer,
			TeamNames = TeamNames, folder = folder, statsFolder = statsFolder, departed = departed, timeoutsLeft = timeoutsLeft, teamViolations = teamViolations,
			repeatCounts = repeatCounts, States = States, SAME_STATE = SAME_STATE, PeriodValue = PeriodValue, StateEndsAt = StateEndsAt, StatusText = StatusText,
			hold = hold, stopPlay = stopPlay, freezeAll = freezeAll, showClock = showClock, callout = callout, laSet = laSet, laClear = laClear,
			clearStreaks = clearStreaks, ensureStats = ensureStats, snapshotStats = snapshotStats, publishTimeouts = publishTimeouts,
			applyLeagueTeams = applyLeagueTeams, endSkipVote = endSkipVote,
			repeatPeriod = function() return repeatPeriod end,
			setRepeats = function(counts, pd)
				table.clear(repeatCounts)
				for k, n in pairs(counts) do repeatCounts[k] = n end
				repeatPeriod = pd
			end,
			clearPenalty = function()
				penalty, flight = nil, nil
				OF.PenaltyShot, OF.penaltyShooter = false, nil
			end})
	end)
	if not ok then warn("[GameSaves] not running: " .. tostring(err)) end
end
log("started")

local nextState]==]},
	{"\tnextState = result\nend", "\tnextState = Director.saves and Director.saves.next(result) or result -- (GameSaves: a restore takes over here)\nend"},
}
P.LeagueClipboard = {
	{"\tRefControl = true, OfficialsResume = true}", "\tRefControl = true, OfficialsResume = true, GameRestored = true}"},
	{"\tdirector().leagueStoppage = step", [==[
	-- GameSaves (GoatedErik, 2027-01-01): a player in a restored game goes back in their box. The same as the manager putting them there.
	director().leagueSetSlot = function(side, slot, id)
		local lineup = state[side].lineup
		if lineup[slot] == id then return end
		local from = slotOf(lineup, id)
		if from then lineup[from] = lineup[slot] end
		lineup[slot] = id
		auto[side][slot] = nil
		publishLineup(side)
		task.defer(step)
	end
	director().leagueStoppage = step]==]},
}
-- only where LeagueServerLink is installed: lets a restore be logged in Discord through the league server
P.LeagueServerLink = {
	{"\nreturn Link", [==[

-- One small POST, no retries (GameSaves logs restores with it).
function Link.post(path, payload): boolean
	local url, key = target()
	if not url then return false end
	local ok, res = pcall(function()
		return HttpService:RequestAsync({Url = url .. path, Method = "POST", Headers = {["Content-Type"] = "application/json", ["X-FBL-Game-Key"] = key},
			Body = HttpService:JSONEncode(payload)})
	end)
	if not (ok and res.Success) then warn("[LeagueServer] " .. path .. ": " .. tostring(ok and res.StatusCode or res)) end
	return ok and res.Success
end

return Link]==]},
}
return P
