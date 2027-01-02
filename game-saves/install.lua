-- Adds game saves and /restore to a TEST COPY of the League Server. Run once in Studio's Edit mode (command bar).
-- It checks everything first and changes nothing if a script isn't what it expects. Originals go in ServerStorage.GameDirectorBackups.
local LIVE = {[81668714713302] = true}
assert(not LIVE[game.PlaceId], "this is the live League Server: not here")
local TAG = "_before_GameSaves_2027-01-01"
local SSS, SS = game:GetService("ServerScriptService"), game:GetService("ServerStorage")
local GD = SSS.GameDirector
assert(not GD:FindFirstChild("GameSaves"), "already installed")
local P = (function()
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

end)()
local where = {Main = GD:FindFirstChild("Main"), LeagueClipboard = SSS:FindFirstChild("LeagueClipboard"), LeagueServerLink = SSS:FindFirstChild("LeagueServerLink")}
assert(where.Main and where.LeagueClipboard, "Main or LeagueClipboard is missing")
local new = {}
for name, list in P do
	local m = where[name]
	if m then
		local s = m.Source:gsub("\r\n", "\n")
		for _, p in list do
			local i, j = s:find(p[1], 1, true)
			assert(i, name .. " missing: " .. p[1])
			assert(not s:find(p[1], j + 1, true), name .. " twice: " .. p[1])
			s = s:sub(1, i - 1) .. p[2] .. s:sub(j + 1)
		end
		new[name] = s
	end
end
local store = SS:FindFirstChild("GameDirectorBackups") or Instance.new("Folder")
store.Name = "GameDirectorBackups"
store.Parent = SS
local done = {}
for name, s in new do
	local m = where[name]
	local b = m:Clone()
	b.Name = name .. TAG
	if b:IsA("BaseScript") then b.Enabled = false end
	b.Parent = store
	m.Source = s
	table.insert(done, name .. " " .. #s)
end
local g = Instance.new("ModuleScript")
g.Name = "GameSaves"
g.Source = [====[
-- GameSaves (GoatedErik, 2027-01-01): saves every league game while it's played, so an official can bring it back after a
-- crash, or go back to before an exploiter messed with it.
--
-- WHAT'S SAVED: score, half, clock, Last Attack / overtime, timeouts, violations, both rosters, lineups and managers, and
--   every player's stats. NOT saved: where the ball and players are, and hot / cold rings. Play restarts with a tip-off (during a
--   Last Attack or while a team is behind in overtime: with the keeper of the team that had the ball).
-- WHEN: every 10 s, and right after a goal, score change, timeout, new half or official takeover.
-- CODES: each game gets one, like FBL-7K3Q. A save is never written over: each has its own number, and old ones stay.
--
-- Chat commands, for the Refs team only (in Studio: anyone):
--   /saves                     the latest games           /saves FBL-7K3Q           that game's saves
--   /restore FBL-7K3Q          its newest save            /restore FBL-7K3Q 12:30   the last save at or before 12:30 on the clock
--   /restore FBL-7K3Q #41      that exact save            /resume                   start play once everyone is back
--   /cancelrestore             leave it for now (it can be restored again)
--   Whoever restored a game can also /resume or cancel it from Home or Away, so an official who plays can go back first.
--
-- ONE SERVER OWNS A GAME. Restoring moves it here: a server still running it stops, and can't report a result. A finished game
-- can't be restored. So no goal, stat or result is ever counted twice.
-- Only this server script reads or writes saves. Players' games have no remote for it, and nothing they send is used.
-- Captain scrimmages aren't saved.
local DataStoreService = game:GetService("DataStoreService")
local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local SSS = game:GetService("ServerScriptService")
local TextChatService = game:GetService("TextChatService")

local STORE = "FBL_GameSaves_v1" -- Studio uses its own store, so tests never mix with real games
local SAVE_EVERY = 10 -- seconds
local SETTLE = 0.6 -- seconds after a goal before saving it, so the assist and the keeper's stats are in
local KEEP_ALL = 30 -- the newest automatic saves all stay (5 minutes); older ones thin out to one a minute
local KEEP_GAMES, KEEP_DAYS = 40, 14 -- older games' saves are deleted
local CONFIRM_SECONDS = 20
local WAIT_MINUTES = 20 -- how long a restored game waits for /resume
local RESUME_SECONDS = 10
local LEAVING_SECONDS = 30 -- how far back to look for the full line-ups once everyone is leaving
local FINISH_TRIES = 12 -- about 5 minutes
local LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789" -- no I, L, O, 0 or 1
local SIDES = {"Home", "Away"}
local STUDIO = RunService:IsStudio()

local SAVE_STATES = {Positioning = true, TipOff = true, Live = true, GoalScored = true, DeadBall = true, PenaltyShot = true,
	Timeout = true, Halftime = true, ShortHanded = true, RefControl = true, OfficialsResume = true}
local NO_GAME = {Starting = true, WaitingForPlayers = true, Intermission = true, LeagueCountdown = true, ScrimmageCaptains = true, Draft = true}
local LA_MODES = {attack = true, loose = true, wait = true, answer = true, ot = true, otmust = true, otlead = true}

local GameSaves = {}

function GameSaves.start(C) -- C: the parts of GameDirector.Main this needs
	local D, sb, TM, OF, BM, Config = C.Director, C.sb, C.TM, C.OF, C.BM, C.Config
	local ME = (game.JobId ~= "" and game.JobId) or ("studio-" .. HttpService:GenerateGUID(false))
	local setup = RS:WaitForChild("LeagueSetup", 30)
	if not setup then warn("[GameSaves] off: this isn't the League Server") return end

	local match = nil -- the game being saved: {code, epoch, n, last, sig, over, finishing, done}
	local ended = nil -- the game PostGame is about, kept so that nothing that happens to match can change its answer
	local writing, restoring = false, false
	local wanted = nil -- {why, at}: a save to make soon
	local returning = nil -- the restored save whose players are still being put back
	local go, cancel = false, false

	local function log(msg) print("[GameSaves] " .. msg) end
	local function isOfficial(p) return STUDIO or (p.Team ~= nil and p.Team.Name == "Refs") end
	local YELLOW = Color3.fromRGB(255, 196, 0)
	local function tell(p, text) -- in that player's chat only
		local ev = RS:FindFirstChild("ExploiterAlert")
		if ev and p.Parent then ev:FireClient(p, text, YELLOW) end
	end
	local function tellOfficials(text)
		log(text)
		for _, p in ipairs(Players:GetPlayers()) do if isOfficial(p) then tell(p, text) end end
	end

	-- ===== storage =====
	local store = nil
	local function memoryStore() -- Studio without "Enable Studio Access to API Services": saves last for this test only
		local t = {}
		local function copy(v) return v ~= nil and HttpService:JSONDecode(HttpService:JSONEncode(v)) or nil end
		return {
			GetAsync = function(_, k) return copy(t[k]) end,
			SetAsync = function(_, k, v) t[k] = copy(v) end,
			RemoveAsync = function(_, k) t[k] = nil end,
			UpdateAsync = function(_, k, fn)
				local new = fn(copy(t[k]))
				if new == nil then return nil end
				t[k] = copy(new)
				return copy(new)
			end,
		}
	end
	local function call(tries, method, ...): (boolean, any)
		local err
		for i = 1, tries do
			local args = table.pack(...)
			local ok, res = pcall(function()
				store = store or DataStoreService:GetDataStore(STUDIO and STORE .. "_StudioTest" or STORE)
				return store[method](store, table.unpack(args, 1, args.n))
			end)
			if ok then return true, res end
			err = tostring(res)
			if STUDIO and (err:find("API") or err:find("publish")) then
				warn("[GameSaves] no data stores in this Studio session, so saves only last until you stop the test")
				store = memoryStore()
				return call(1, method, ...)
			end
			if i < tries then task.wait(2 * i) end
		end
		return false, err
	end
	local function gameKey(code) return "m_" .. code end
	-- the epoch goes up each time a game changes hands, so an old server can never write over the new one's saves
	-- (k: the entry a restore adds points at the save it came from)
	local function saveKey(code, e) return "s_" .. code .. "_" .. (e.k or (e.e .. "_" .. e.n)) end

	-- ===== reading the game =====
	local function shown(pd, rem) return (pd - 1) * Config.HalfLengthSeconds + math.max(0, Config.HalfLengthSeconds - rem) end
	local function clockText(s) s = math.floor(s) return string.format("%d:%02d", s // 60, s % 60) end
	local function halfText(pd) return pd == 1 and "1st half" or "2nd half" end
	local function scoreText(e) return string.format("%d-%d, %s %s", e.h, e.a, halfText(e.pd), clockText(e.ck)) end

	-- who is where: managers, goalkeepers and the lineup boxes
	local function placesNow()
		local out = {at = os.clock(), players = TM.count("Home") + TM.count("Away")}
		for _, side in ipairs(SIDES) do
			local on = D.leagueLineup and D.leagueLineup[side] or {}
			local gk = TM.getKeeper(side)
			out[side] = {manager = setup:GetAttribute(side .. "Manager") or 0, keeper = gk and gk.UserId or 0,
				lineup = {tip = on.tip or 0, left = on.left or 0, right = on.right or 0, gk = on.gk or 0}}
		end
		return out
	end
	-- When a server shuts down, players go first, and the boxes and managers empty with them. So a save made then uses the places
	-- from just before they left.
	local recent, closing = {}, false -- recent: one a second, for LEAVING_SECONDS
	local function notePlaces()
		if #recent > 0 and os.clock() - recent[#recent].at < 1 then return end
		table.insert(recent, placesNow())
		while os.clock() - recent[1].at > LEAVING_SECONDS do table.remove(recent, 1) end
	end
	local function places()
		local best = placesNow()
		if closing or best.players == 0 then
			for i = #recent, 1, -1 do
				if os.clock() - recent[i].at <= LEAVING_SECONDS and recent[i].players > best.players then best = recent[i] end
			end
		end
		return best
	end

	local function read()
		if not SAVE_STATES[D.state] or (D.period or 0) < 1 or D.scrimmage or D.noContest or D.periodOver then return nil end
		if (D.official or D.state == "OfficialsResume") and D.offResume == "WaitingForPlayers" then return nil end
		local pd, rem = D.period, D.remaining
		local between = D.state == "Halftime" or ((D.official or D.state == "OfficialsResume") and (D.offResume == "Halftime" or D.offResume == "EndOfPeriod"))
		if pd == 1 and between then pd, rem = 2, Config.HalfLengthSeconds end
		if rem <= 0 and not D.la and not D.official then return nil end -- the half has just ended: the next state saves it
		if pd > 2 then return nil end
		local data = {v = 1, pd = pd, rem = math.floor(rem * 10 + 0.5) / 10, h = sb.HomeScore.Value, a = sb.AwayScore.Value, poss = nil, ot = C.folder:GetAttribute("Overtime") == true,
			home = {}, away = {}, season = setup:GetAttribute("Season"), rows = {}, repeats = {}}
		local h = BM.getHolder()
		local pt = (h and h.Team and h.Team.Name) or OF.getPossession() or (D.offPoss and D.offPoss.team)
		if pt == "Home" or pt == "Away" then data.poss = pt end
		if D.la then data.la = {mode = D.la.mode, team = D.la.team, winner = D.la.winner, armed = D.la.armed} end
		local where = places()
		for _, side in ipairs(SIDES) do
			local w = where[side]
			data[string.lower(side)] = {team = setup:GetAttribute(side .. "Team"), kit = setup:GetAttribute(side .. "Kit"), manager = w.manager,
				keeper = w.keeper, timeouts = C.timeoutsLeft[side], violations = C.teamViolations[side],
				lineup = table.clone(w.lineup)}
		end
		if C.repeatPeriod() == D.period and pd == D.period then for k, n in pairs(C.repeatCounts) do data.repeats[k] = n end end
		local seen = {}
		for _, f in ipairs(C.statsFolder:GetChildren()) do
			local id = f:GetAttribute("UserId") or 0
			if id ~= 0 and not seen[id] then
				seen[id] = true
				table.insert(data.rows, {id = id, name = f.PlayerName.Value, side = f.Team.Value, vals = C.snapshotStats(f)})
			end
		end
		for id, d in pairs(C.departed) do
			if not seen[id] then seen[id] = true table.insert(data.rows, {id = id, name = d.name, side = d.team, vals = table.clone(d.values)}) end
		end
		for _, side in ipairs(SIDES) do -- (on a team, but no stats yet)
			for _, p in ipairs(TM.roster(side)) do
				if not seen[p.UserId] then seen[p.UserId] = true table.insert(data.rows, {id = p.UserId, name = p.Name, side = side, vals = {}}) end
			end
		end
		table.sort(data.rows, function(x, y) return x.id < y.id end)
		return data
	end

	-- A save is checked before anything is changed, so a damaged one can't break the game.
	local function number(x, lo, hi) return type(x) == "number" and x == x and x >= lo and x <= hi end
	local function problem(d): string?
		if type(d) ~= "table" or d.v ~= 1 then return "it can't be read" end
		if d.pd ~= 1 and d.pd ~= 2 then return "the half is missing" end
		if not number(d.rem, -14400, Config.HalfLengthSeconds) then return "the clock is wrong" end
		if not number(d.h, 0, 999) or not number(d.a, 0, 999) then return "the score is wrong" end
		for _, s in ipairs({"home", "away"}) do
			local t = d[s]
			if type(t) ~= "table" or type(t.team) ~= "string" or not C.Franchises.get(t.team) or type(t.lineup) ~= "table" then return "the teams are missing" end
			if not number(t.timeouts, 0, 99) or not number(t.violations, 0, 9999) then return "the timeouts are wrong" end
		end
		if d.la ~= nil and (type(d.la) ~= "table" or not LA_MODES[d.la.mode]) then return "the Last Attack is wrong" end
		if type(d.rows) ~= "table" or #d.rows > 200 then return "the stats are missing" end
		for _, r in ipairs(d.rows) do
			if type(r) ~= "table" or type(r.id) ~= "number" or type(r.name) ~= "string" or type(r.side) ~= "string" or type(r.vals) ~= "table" then return "the stats are wrong" end
			for _, v in pairs(r.vals) do if not number(v, -99999, 99999) then return "the stats are wrong" end end
		end
		return nil
	end

	-- ===== saving =====
	local function entryOf(m, data, why)
		return {n = m.n + 1, e = m.epoch, at = os.time(), pd = data.pd, ck = math.floor(shown(data.pd, data.rem)), h = data.h, a = data.a, why = why}
	end
	-- older automatic saves thin out to one a minute; every other save stays
	local function thin(list)
		local autos = 0
		for _, e in ipairs(list) do if e.why == "auto" then autos += 1 end end
		local keep, gone, lastMinute, k = {}, {}, nil, 0
		for _, e in ipairs(list) do
			local stay = true
			if e.why == "auto" then
				k += 1
				if k <= autos - KEEP_ALL then
					local minute = e.at // 60
					stay = minute ~= lastMinute
					lastMinute = minute
				end
			end
			table.insert(stay and keep or gone, e)
		end
		return keep, gone
	end
	local function movedAway(m)
		if match ~= m or D.state == "PostGame" then return end -- (PostGame: finish finds out for itself)
		match = nil
		if NO_GAME[D.state] then return end
		D.movedAway = true
		D.refRequested, D.autoRequested = true, true -- every state stops at its next check; GameSaves.next takes it from there
	end
	local function save(why): boolean
		local m = match
		if not m or m.over then return false end
		local data = read()
		if not data then return false end
		local sig = HttpService:JSONEncode(data)
		if why == "auto" and sig == m.sig and os.clock() - m.last < 60 then return true end -- nothing changed (a timeout, say)
		writing = true
		m.last = os.clock()
		local e = entryOf(m, data, why)
		local ok, err = call(2, "SetAsync", saveKey(m.code, e), data)
		local lost, gone = false, {}
		if ok then
			ok, err = call(2, "UpdateAsync", gameKey(m.code), function(rec)
				lost, gone = false, {}
				if type(rec) ~= "table" then return nil end
				if rec.owner ~= ME or rec.epoch ~= m.epoch then lost = true return nil end
				if rec.status ~= "live" then return nil end
				if #rec.list > 0 and rec.list[#rec.list].n >= e.n then return rec end -- (a retry of one that did arrive)
				table.insert(rec.list, e)
				rec.list, gone = thin(rec.list)
				rec.n, rec.seen = e.n, e.at
				return rec
			end)
		end
		writing = false
		if lost then
			task.spawn(call, 1, "RemoveAsync", saveKey(m.code, e))
			movedAway(m)
			return false
		end
		if not ok then
			m.failed = (m.failed or 0) + 1
			warn("[GameSaves] save failed: " .. tostring(err))
			if m.failed == 3 then tellOfficials("Game saves aren't working right now (Roblox data stores). The game goes on, and saving keeps trying.") end
			return false
		end
		if (m.failed or 0) >= 3 then tellOfficials("Game saves are working again.") end
		m.failed = 0
		m.n, m.sig = e.n, sig
		if #gone > 0 then task.spawn(function() for _, g in ipairs(gone) do call(1, "RemoveAsync", saveKey(m.code, g)) end end) end
		return true
	end

	local function deleteGame(code)
		local ok, rec = call(1, "GetAsync", gameKey(code))
		if not ok then return end
		for _, e in ipairs(type(rec) == "table" and rec.list or {}) do
			call(1, "RemoveAsync", saveKey(code, e))
			task.wait(0.5)
		end
		call(1, "RemoveAsync", gameKey(code))
	end
	local function begin()
		local names = {C.TeamNames.name("Home"), C.TeamNames.name("Away")}
		for _ = 1, 5 do
			local code = ""
			for _ = 1, 4 do local i = math.random(1, #LETTERS) code ..= LETTERS:sub(i, i) end
			local taken = false
			local now = os.time()
			local ok, err = call(2, "UpdateAsync", gameKey(code), function(old)
				taken = old ~= nil and not (old.owner == ME and old.at == now)
				if taken then return nil end
				return {code = code, home = names[1], away = names[2], season = setup:GetAttribute("Season"), at = now, seen = now, owner = ME, epoch = 1,
					status = "live", n = 0, list = {}, restores = {}}
			end)
			if not ok then return nil, err end
			if not taken then
				local m = {code = code, epoch = 1, n = 0, last = -1000, sig = ""}
				task.spawn(function()
					local old = {}
					call(3, "UpdateAsync", "recent", function(list)
						list, old = type(list) == "table" and list or {}, {}
						table.insert(list, {code = code, at = now})
						while #list > KEEP_GAMES or (list[1] and now - list[1].at > KEEP_DAYS * 86400) do table.insert(old, table.remove(list, 1)) end
						return list
					end)
					for _, g in ipairs(old) do deleteGame(g.code) end
				end)
				tellOfficials("This game is being saved as FBL-" .. code .. ". After a crash, type /restore FBL-" .. code .. " in a new server.")
				return m
			end
		end
		return nil, "no free code"
	end

	-- PostGame asks this before the result is sent anywhere: true only for the one server that owns the game.
	local function finish(): boolean
		local m = ended
		if not m then return true end -- never saved, so it can't have been restored anywhere else
		if m.finishing then
			while m.done == nil do task.wait(0.2) end
			return m.done
		end
		m.finishing, m.over = true, true
		local h, a = sb.HomeScore.Value, sb.AwayScore.Value
		for i = 1, FINISH_TRIES do
			local mine = true
			local ok, err = call(1, "UpdateAsync", gameKey(m.code), function(rec)
				mine = true
				if type(rec) ~= "table" then return nil end
				if rec.owner ~= ME or rec.epoch ~= m.epoch then mine = false return nil end
				rec.status, rec.final, rec.ended = "finished", {h = h, a = a}, os.time()
				return rec
			end)
			if ok then
				m.done = mine
				if not mine then tellOfficials("This result was not sent: the game was restored in another server, and that one counts.") end
				return mine
			end
			warn("[GameSaves] can't check who owns FBL-" .. m.code .. " yet: " .. tostring(err))
			if i < FINISH_TRIES then task.wait(math.min(30, 2 ^ i)) end
		end
		warn("[GameSaves] sending the result without that check")
		m.done = true
		return true
	end

	-- ===== putting a save back =====
	local function seat(p, side)
		local t = p.Team and p.Team.Name
		if t == side or t == "Refs" then return end
		if t == "Home" or t == "Away" then TM.toFans(p, "game restored") end
		if t == "Media" then p.Team = game:GetService("Teams").Fans end
		TM.draftTo(p, side, "game restored")
	end
	-- lineup box, goalkeeper and manager, once for each player, when they're back on their team
	local function settleIn()
		local r = returning
		if not r then return end
		for _, row in ipairs(r.data.rows) do
			local p = not r.placed[row.id] and Players:GetPlayerByUserId(row.id) or nil
			if p and p.Team and p.Team.Name == row.side and (row.side == "Home" or row.side == "Away") then
				r.placed[row.id] = true
				local side, t = row.side, r.data[string.lower(row.side)]
				if t.manager == row.id and (setup:GetAttribute(side .. "Manager") or 0) == 0 then
					setup:SetAttribute(side .. "Manager", row.id)
					p:SetAttribute("LeagueManager", side)
				end
				local slot = nil
				for s, id in pairs(t.lineup) do if id == row.id then slot = s end end
				if slot and D.leagueSetSlot then D.leagueSetSlot(side, slot, row.id)
				elseif t.keeper == row.id then TM.setKeeper(side, p) end
			end
		end
	end

	local function apply(r)
		local d = r.data
		C.clearStreaks()
		C.clearPenalty()
		C.laClear()
		C.endSkipVote()
		D.pending, D.timeoutRequest, D.penaltyEvent, D.penaltyThrow, D.forcedResult, D.offCall = nil, nil, nil, nil, nil, nil
		D.offPrev, D.offResume, D.offPoss, D.officialRef, D.offCallFor = nil, nil, nil, nil, nil
		D.leagueStart, D.leagueCancel, D.periodEndedAt = nil, nil, nil
		D.periodOver, D.noContest, D.official, D.tipoffLock = false, false, false, false
		for _, a in ipairs({"PG_Active", "TS_Active", "DR_Active", "GoldenGoal"}) do C.folder:SetAttribute(a, false) end
		C.folder:SetAttribute("EndBoard", "")
		C.folder:SetAttribute("AutoRef", true)
		sb:SetAttribute("DirectorClock", false)
		BM.PreferNewest, BM.AutoReplace, BM.IdleRescueEnabled = false, true, true
		TM.JoinsOpen = function() return true end
		TM.CanJoinNow = function() return true end
		TM.DraftHold = true
		BM.cleanup()
		OF.resetMatch()
		OF.resetPossession()
		-- score and clock
		sb.HomeScore.Value, sb.AwayScore.Value = d.h, d.a
		D.period, D.remaining = d.pd, d.rem
		C.PeriodValue.Value = d.pd
		C.showClock()
		for _, side in ipairs(SIDES) do
			local t = d[string.lower(side)]
			C.timeoutsLeft[side], C.teamViolations[side] = t.timeouts, t.violations
			setup:SetAttribute(side .. "Team", t.team)
			setup:SetAttribute(side .. "Kit", t.kit)
		end
		if type(d.season) == "string" and table.find(string.split(setup:GetAttribute("Seasons") or "", ","), d.season) then setup:SetAttribute("Season", d.season) end
		C.publishTimeouts()
		C.setRepeats(type(d.repeats) == "table" and d.repeats or {}, d.pd)
		if d.la then
			C.laSet(d.la.mode, d.la.team, d.la.winner)
			D.la.armed = d.la.armed
		end
		C.folder:SetAttribute("Overtime", d.ot == true)
		-- stats: exactly what the save has
		for _, f in ipairs(C.statsFolder:GetChildren()) do f:Destroy() end
		table.clear(C.departed)
		if r.clear then TM.clearTeams() end -- another game was being played here
		for _, row in ipairs(d.rows) do
			local f = RS.GameStats.Example:Clone()
			f.Name, f.PlayerName.Value, f.Team.Value = row.name, row.name, row.side
			f:SetAttribute("UserId", row.id)
			for k, v in pairs(row.vals) do
				local x = f:FindFirstChild(k)
				if x and (x:IsA("IntValue") or x:IsA("NumberValue")) then x.Value = v end
			end
			f.Parent = C.statsFolder
			local p = Players:GetPlayerByUserId(row.id)
			if not p then C.departed[row.id] = {name = row.name, team = row.side, values = table.clone(row.vals)} end -- back on their team when they join
			if p and not r.stay and (row.side == "Home" or row.side == "Away") then seat(p, row.side) end
		end
		C.applyLeagueTeams()
		C.ensureStats()
		returning = {data = d, placed = {}}
		if r.stay then -- same game, same server: whoever is on their team keeps the place they have now; only the others are still to come back
			for _, row in ipairs(d.rows) do
				local p = Players:GetPlayerByUserId(row.id)
				if p and p.Team and p.Team.Name == row.side then returning.placed[row.id] = true end
			end
		end
		settleIn()
	end

	local function restart(d): string
		local la = D.la
		if la and la.mode ~= "ot" and la.mode ~= "loose" then
			local t = d.poss or la.team
			if la.mode == "attack" then t = la.team elseif la.mode == "answer" then t = la.winner end
			D.timeoutRequest = {team = t, kind = "resume"}
			return "Timeout"
		end
		return "Positioning"
	end

	local current = nil -- the save on the field
	C.SAME_STATE.GameRestored = "GameRestored" -- an official can take over while it waits, and hand back
	function C.States.GameRestored()
		D.refRequested, D.autoRequested = false, false
		C.stopPlay()
		C.freezeAll(false)
		local r = D.restoreData
		D.restoreData = nil
		if r then
			go, cancel, restoring = false, false, false
			apply(r)
			current, match = r, r.m
			local text = string.format("GAME RESTORED - %s, %s %s", string.format("%d-%d", r.data.h, r.data.a), halfText(r.data.pd), clockText(shown(r.data.pd, r.data.rem)))
			C.Announcer.say(text, C.Announcer.Colors.Warning)
			C.callout("timeout", "GAME RESTORED", string.format("%d-%d  |  %s %s  |  waiting for the official to resume", r.data.h, r.data.a, halfText(r.data.pd), clockText(shown(r.data.pd, r.data.rem))))
			tellOfficials("Restored FBL-" .. r.m.code .. ". Type /resume when everyone is back, or /cancelrestore.")
		end
		if not current then return "WaitingForPlayers" end
		C.StateEndsAt.Value = 0
		local giveUp = os.clock() + WAIT_MINUTES * 60
		while not go do
			if D.refRequested then return "RefControl" end
			if cancel or os.clock() > giveUp then
				cancel = false
				C.Announcer.say("Restored game put away", C.Announcer.Colors.Warning)
				match, returning, current = nil, nil, nil
				C.laClear()
				C.folder:SetAttribute("Overtime", false)
				D.period = 0
				TM.clearTeams()
				return "WaitingForPlayers"
			end
			settleIn()
			C.StatusText.Value = string.format("Game restored - waiting for players (Home %d, Away %d) and an official", TM.count("Home"), TM.count("Away"))
			task.wait(0.25)
		end
		go = false
		local early = C.hold(RESUME_SECONDS, function(s) return "Game restored - play resumes in " .. s .. "s" end, function() settleIn() return nil end)
		if early then return early end
		returning = nil
		return restart(current.data)
	end

	-- GameDirector's main loop asks this after every state.
	local function next_(state)
		if D.restoreData then return "GameRestored" end
		if D.movedAway then
			D.movedAway = nil
			D.refRequested, D.autoRequested, D.official = false, false, false
			C.stopPlay()
			C.freezeAll(false)
			C.clearPenalty()
			C.laClear()
			C.folder:SetAttribute("Overtime", false)
			C.folder:SetAttribute("AutoRef", true)
			BM.PreferNewest, BM.AutoReplace, BM.IdleRescueEnabled = false, true, true
			TM.JoinsOpen = function() return true end
			BM.cleanup()
			D.period = 0
			D.pending, D.timeoutRequest, D.offCall, D.offPrev, D.offResume, D.offPoss, D.officialRef = nil, nil, nil, nil, nil, nil, nil
			C.Announcer.say("This game was restored in another server, so it stops here", C.Announcer.Colors.Warning)
			C.callout("timeout", "GAME MOVED", "An official restored this game in another server")
			TM.clearTeams()
			return "WaitingForPlayers"
		end
		if state == "PostGame" then ended = match end
		return state
	end

	-- ===== commands =====
	local function ago(t)
		local s = math.max(0, os.time() - t)
		if s < 90 then return s .. " s ago" elseif s < 5400 then return math.floor(s / 60 + 0.5) .. " min ago" elseif s < 129600 then return math.floor(s / 3600 + 0.5) .. " h ago" end
		return math.floor(s / 86400 + 0.5) .. " days ago"
	end
	local function readCode(s)
		s = string.upper(s or ""):gsub("[^%w]", "")
		if #s == 7 and s:sub(1, 3) == "FBL" then s = s:sub(4) end
		return #s == 4 and s or nil
	end
	local function listGames(p)
		local ok, list = call(2, "GetAsync", "recent")
		if not ok then tell(p, "Can't reach the saves right now. Try again in a minute.") return end
		list = type(list) == "table" and list or {}
		if #list == 0 then tell(p, "No saved games yet.") return end
		for i = #list, math.max(1, #list - 5), -1 do
			local okR, rec = call(1, "GetAsync", gameKey(list[i].code))
			if okR and type(rec) == "table" then
				local e = rec.list[#rec.list]
				local where = rec.status == "finished" and string.format("finished %d-%d", rec.final.h, rec.final.a) or (e and scoreText(e) or "just started")
				tell(p, string.format("FBL-%s  %s vs %s  %s  (%s)", rec.code, rec.home, rec.away, where, ago(rec.seen)))
			end
		end
		tell(p, "/saves FBL-CODE shows one game's saves. /restore FBL-CODE brings it back.")
	end
	local WHY = {auto = "", goal = "goal", start = "start", half = "new half", timeout = "timeout", official = "official took over", score = "score changed",
		before = "just before a restore", restored = "a restore went back to this", used = "restored later", closing = "server closing"}
	local function listSaves(p, code)
		local ok, rec = call(2, "GetAsync", gameKey(code))
		if not ok then tell(p, "Can't reach the saves right now. Try again in a minute.") return end
		if type(rec) ~= "table" then tell(p, "There's no saved game FBL-" .. code .. ".") return end
		local show, autos = {}, 0
		for i = #rec.list, 1, -1 do -- the newest automatic ones, and every other kind
			local e = rec.list[i]
			if e.why ~= "auto" or autos < 3 then
				if e.why == "auto" then autos += 1 end
				table.insert(show, 1, e)
				if #show == 15 then break end
			end
		end
		tell(p, string.format("FBL-%s  %s vs %s%s", code, rec.home, rec.away, rec.status == "finished" and "  (finished)" or ""))
		for _, e in ipairs(show) do tell(p, string.format("#%d  %s  %s", e.n, scoreText(e), WHY[e.why] or "")) end
		tell(p, "/restore FBL-" .. code .. " 12:30 goes back to the last save at or before 12:30 on the clock. #41 picks an exact save.")
	end

	local function pick(list, spec): (any, string?)
		if spec == "" then return list[#list] end
		local mins, secs = spec:match("^(%d+):(%d%d)$")
		if mins then
			local at = tonumber(mins) * 60 + tonumber(secs)
			for i = #list, 1, -1 do if list[i].ck <= at then return list[i] end end
			return nil, "There's no save that early."
		end
		local n = tonumber(spec:match("^#?(%d+)$"))
		if not n then return nil, "Type it like /restore FBL-7K3Q, /restore FBL-7K3Q 12:30 or /restore FBL-7K3Q #41." end
		for _, e in ipairs(list) do if e.n == n then return e end end
		return nil, "There's no save #" .. n .. ". Type /saves and the code to see them."
	end

	local confirm = {} -- [player] = {what, at}
	local function restore(p, code, spec)
		if restoring then tell(p, "A restore is already running.") return end
		if D.state == "PostGame" then tell(p, "The game here just ended. Try again once the results are off the screen.") return end
		if D.scrimmage then tell(p, "Finish or cancel the captain scrimmage first.") return end
		restoring = true
		local function stop(why) restoring = false tell(p, why) end
		local ok, rec = call(2, "GetAsync", gameKey(code))
		if not ok then return stop("Can't reach the saves right now. Try again in a minute.") end
		if type(rec) ~= "table" then return stop("There's no saved game FBL-" .. code .. ".") end
		local function finished(r) return string.format("FBL-%s already finished %d-%d, so it can't be restored. That keeps its result from counting twice.", code, r.final.h, r.final.a) end
		if rec.status == "finished" then return stop(finished(rec)) end
		if #rec.list == 0 then return stop("FBL-" .. code .. " has no saves yet.") end
		local what = code .. spec
		local c = confirm[p]
		local sure = c and c.what == what and os.clock() - c.at < CONFIRM_SECONDS
		local e, why = pick(rec.list, sure and "#" .. c.n or spec) -- (typed again: exactly the save the first message named, not a newer one)
		if not e then return stop(why) end
		-- read and check it before changing anything. Without a time or number, a damaged newest save falls back to the one before.
		local data, bad = nil, "it can't be read"
		for i = #rec.list, 1, -1 do
			local x = rec.list[i]
			if x.n <= e.n then
				local okS, d = call(2, "GetAsync", saveKey(code, x))
				if not okS then return stop("Can't reach the saves right now. Try again in a minute.") end
				bad = problem(d)
				if not bad then e, data = x, d break end
				if spec ~= "" or e.n - x.n > 20 then break end
			end
		end
		if not data then return stop("That save is damaged (" .. tostring(bad) .. "). Pick an older one from /saves FBL-" .. code .. ".") end

		local here = match ~= nil and match.code == code and not NO_GAME[D.state] and D.state ~= "PostGame"
		local busyHere = not NO_GAME[D.state]
		local busyThere = rec.owner ~= ME and os.time() - rec.seen < 45
		if (busyHere or busyThere) and not sure then
			confirm[p] = {what = what, at = os.clock(), n = e.n}
			return stop(string.format("That goes back to %s (%s). %s Type it again within %d seconds to do it.", scoreText(e), ago(e.at),
				busyHere and "The game being played here stops." or "It's still being played in another server, which will stop.", CONFIRM_SECONDS))
		end
		confirm[p] = nil

		while writing do task.wait(0.1) end
		if match and not match.over then save("before") end -- so this restore can be undone
		while writing do task.wait(0.1) end
		local err2, new = nil, nil
		local ok2 = call(3, "UpdateAsync", gameKey(code), function(r)
			err2, new = nil, nil
			if type(r) ~= "table" then err2 = "That game's saves are gone." return nil end
			if r.status == "finished" then err2 = finished(r) return nil end
			r.owner, r.epoch, r.seen = ME, r.epoch + 1, os.time()
			r.restores = r.restores or {}
			table.insert(r.restores, {at = os.time(), by = p.UserId, n = e.n})
			for _, x in ipairs(r.list) do if x.n == e.n and x.why == "auto" then x.why = "used" end end -- never thinned out
			r.n += 1
			-- the newest save is now the one that was picked, not the ones an exploiter spoiled
			table.insert(r.list, {n = r.n, e = r.epoch, k = e.k or (e.e .. "_" .. e.n), at = os.time(), pd = e.pd, ck = e.ck, h = e.h, a = e.a, why = "restored"})
			while #r.restores > 20 do table.remove(r.restores, 1) end
			new = r
			return r
		end)
		if not ok2 then return stop("Can't reach the saves right now, so nothing was changed. Try again in a minute.") end
		if err2 then return stop(err2) end
		match = nil -- nothing is saved until the restored game is in place
		log(string.format("%s restored FBL-%s save #%d (%s)", p.Name, code, e.n, scoreText(e)))
		D.restoreData = {by = p.UserId, m = {code = code, epoch = new.epoch, n = new.n, last = -1000, sig = ""}, data = data, stay = here, clear = busyHere and not here}
		D.refRequested, D.autoRequested = true, true -- every state stops at its next check, then next_ starts GameRestored
		task.spawn(function()
			local link = SSS:FindFirstChild("LeagueServerLink")
			local okL, L = pcall(function() return link and require(link) end)
			if not okL or type(L) ~= "table" or not L.post then return end
			pcall(L.post, "/v1/restores", {code = "FBL-" .. code, save = e.n, home = rec.home, away = rec.away, homeScore = e.h, awayScore = e.a, period = e.pd, clock = e.ck,
				savedAt = e.at, by = {id = p.UserId, name = p.Name}, sameServer = rec.owner == ME, server = string.sub(ME, 1, 6)})
		end)
	end

	local lastSaid = {}
	local function command(p, msg)
		local word, rest = msg:match("^%s*(/%a+)%s*(.-)%s*$")
		word = word and string.lower(word)
		if word ~= "/saves" and word ~= "/restore" and word ~= "/resume" and word ~= "/cancelrestore" then return end
		local was = lastSaid[p]
		if was and was.msg == msg and os.clock() - was.at < 1 then return end -- (chat can report one message twice)
		lastSaid[p] = {msg = msg, at = os.clock()}
		-- (whoever restored the game may also resume it after going back to their own team)
		local theirs = (word == "/resume" or word == "/cancelrestore") and D.state == "GameRestored" and current ~= nil and current.by == p.UserId
		if not isOfficial(p) and not theirs then tell(p, "Only officials (the Refs team) can use game saves.") return end
		if word == "/resume" or word == "/cancelrestore" then
			if D.state ~= "GameRestored" then tell(p, "No restored game is waiting.") return end
			if word == "/cancelrestore" then cancel = true return end
			local need = Config.LeagueMinPlayers or 4
			local c = confirm[p]
			if not STUDIO and (TM.count("Home") < need or TM.count("Away") < need) and not (c and c.what == "resume" and os.clock() - c.at < CONFIRM_SECONDS) then
				confirm[p] = {what = "resume", at = os.clock()}
				tell(p, string.format("Home has %d players and Away has %d. Type /resume again to start anyway.", TM.count("Home"), TM.count("Away")))
				return
			end
			confirm[p] = nil
			go = true
			return
		end
		local codeText, spec = rest:match("^(%S*)%s*(.-)$")
		if word == "/saves" and codeText == "" then listGames(p) return end
		local code = readCode(codeText)
		if not code then tell(p, "Codes look like FBL-7K3Q. Type /saves to see the latest games.") return end
		if word == "/saves" then listSaves(p, code) return end
		local ok, err = pcall(restore, p, code, spec)
		if not ok then
			if not D.restoreData then restoring = false end
			warn("[GameSaves] restore error: " .. tostring(err))
			tell(p, "The restore hit an error and was stopped. Try another save.")
		end
	end
	local function hook(p) p.Chatted:Connect(function(msg) command(p, msg) end) end
	for _, p in ipairs(Players:GetPlayers()) do hook(p) end
	Players.PlayerAdded:Connect(hook)
	Players.PlayerRemoving:Connect(function(p) confirm[p], lastSaid[p] = nil, nil end)
	for _, word in ipairs({"saves", "restore", "resume", "cancelrestore"}) do -- typed commands stay out of everyone else's chat
		local c = Instance.new("TextChatCommand")
		c.Name = "GameSaves_" .. word
		c.PrimaryAlias = "/" .. word
		c.AutocompleteVisible = false
		c.Triggered:Connect(function(source, text)
			local p = source and Players:GetPlayerByUserId(source.UserId)
			if p then command(p, text) end
		end)
		c.Parent = TextChatService
	end

	-- ===== the saving loop =====
	local function want(why) wanted = {why = why, at = os.clock() + SETTLE} end
	for _, side in ipairs(SIDES) do
		sb[side .. "Score"].Changed:Connect(function()
			if match and not restoring then want(D.state == "GoalScored" and "goal" or "score") end
		end)
	end
	local lastState, lastPeriod, nextBegin = nil, nil, 0
	local function tick_()
		local st = D.state
		if st ~= lastState then
			if NO_GAME[st] and match then match, current, returning = nil, nil, nil table.clear(recent) end -- (the game ended, or was called off)
			if st == "Timeout" then want("timeout") elseif st == "RefControl" and lastState ~= "DeadBall" then want("official") end
			lastState = st
		end
		if st == "GameRestored" then wanted, lastPeriod = nil, D.period return end -- (the save it came from is the newest until play starts)
		if restoring or D.restoreData or D.movedAway then return end
		if not match then
			if os.clock() < nextBegin or not read() then return end
			nextBegin = os.clock() + 30
			local m, err = begin()
			if not m then warn("[GameSaves] this game isn't being saved yet: " .. tostring(err)) return end
			if restoring or NO_GAME[D.state] then return end
			match, lastPeriod = m, D.period
			wanted = nil
			save("start")
			return
		end
		if not closing then notePlaces() end
		if D.period ~= lastPeriod then lastPeriod = D.period want("half") end
		if wanted and os.clock() >= wanted.at then
			local why = wanted.why
			if read() then wanted = nil save(why) end
		elseif os.clock() - match.last >= SAVE_EVERY then
			save("auto")
		end
	end
	task.spawn(function()
		while true do
			task.wait(0.25)
			local ok, err = pcall(tick_)
			if not ok then writing = false warn("[GameSaves] " .. tostring(err)) end
		end
	end)
	game:BindToClose(function()
		closing = true
		while writing do task.wait(0.1) end
		if match and not restoring then save("closing") end
	end)

	D.saves = {next = next_, finish = finish, code = function() return match and match.code or nil end}
	log("ready")
end

return GameSaves
]====]
g.Parent = GD
return "installed: GameSaves " .. #g.Source .. ", " .. table.concat(done, ", ")
