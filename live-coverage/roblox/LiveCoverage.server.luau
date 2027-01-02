-- LiveCoverage: sends each league game to the league server while it's being played, so the website can show it live:
-- where the ball and every player are (4 times a second), the play-by-play and the live box score.
-- READ-ONLY, like BallLog: it only listens, so it can't change play, and if the league server is down the game carries on.
-- Put it in ServerScriptService as a Script named "LiveCoverage". No other script needs changing.
-- OFF until SERVER_URL is filled in. The key is the experience secret "fbl_game_key": never write it in a script.
-- Scrimmages, /testauto matches and games between custom teams are never sent.
local HttpService = game:GetService("HttpService")
local Players = game:GetService("Players")
local RS = game:GetService("ReplicatedStorage")
local RunService = game:GetService("RunService")
local ServerStorage = game:GetService("ServerStorage")

local SERVER_URL = "" -- the FBL league server's address, e.g. "https://....up.railway.app"
local SECRET_NAME = "fbl_game_key"
local FRAMES_A_SECOND = 4
local SEND_EVERY = 1 -- seconds: one web request a second (Roblox allows 500 a minute)
local KEEP_FRAMES = 60 * FRAMES_A_SECOND -- held back while the league server can't be reached; older ones are dropped
local SIDELINE, GOAL_DEPTH = 3, 25 -- studs past the lines, and into the goals, that still count as on the field

local GD = game:GetService("ServerScriptService"):WaitForChild("GameDirector")
local Config = require(GD:WaitForChild("Config"))
local BM = require(GD:WaitForChild("BallManager"))
local OF = require(GD:WaitForChild("Officiating"))
local TM = require(GD:WaitForChild("TeamManager"))
local BallLog = require(GD:WaitForChild("BallLog"))
local TeamNames = require(RS:WaitForChild("TeamNames"))
local sb = RS:WaitForChild("ScoreboardRemotes"):WaitForChild("sbData")
local statsFolder = RS:WaitForChild("GameStats"):WaitForChild("PlayerStats")
local FIELD = Config.Field

local live = nil -- the game being sent
local refused = false -- the league server turned this match down: nothing more is sent until the next one
local shot = nil -- a shot in the air: {p = roster number, at}
local called = nil -- the last call an official made on a player: {why, at}

-- Studio only: a StringValue "LeagueServerTest" in ServerStorage (Value = key, attribute Url) points at a test server.
local function target()
	local test = RunService:IsStudio() and ServerStorage:FindFirstChild("LeagueServerTest")
	if test then return test:GetAttribute("Url"), test.Value end
	if SERVER_URL == "" then return nil end
	local ok, secret = pcall(function() return HttpService:GetSecret(SECRET_NAME) end)
	if not ok then
		warn("[LiveCoverage] can't read the \"" .. SECRET_NAME .. "\" secret, so this game isn't sent")
		return nil
	end
	return SERVER_URL, secret
end

local function director() return _G.GameDirector or {} end
local function round(n, places)
	local k = 10 ^ (places or 1)
	return math.floor(n * k + 0.5) / k
end
local function sideOf(p)
	local t = typeof(p) == "Instance" and p:IsA("Player") and p.Team and p.Team.Name
	return (t == "Home" and "H") or (t == "Away" and "A") or nil
end
local function isKeeper(p, side)
	local ok, k = pcall(TM.getKeeper, side == "H" and "Home" or "Away")
	return ok and k == p
end
local function since() return round(os.clock() - live.t0, 2) end
-- the clock everyone sees on the scoreboard: it counts up, 0:00 to 20:00 and on
local function clock() return (tonumber(sb.Minutes.Value) or 0) * 60 + (tonumber(sb.Seconds.Value) or 0) end
local function period() return math.max(1, director().period or 1) end

-- a player's number in this game's roster (someone who changes team gets a second one)
local function numberOf(p)
	local side = sideOf(p)
	if not live or not side then return nil end
	local key = p.UserId .. side
	local i = live.numbers[key]
	if not i then
		i = #live.roster + 1
		live.roster[i] = {p.Name, p.UserId, side, 0}
		live.numbers[key] = i
	end
	return i
end

local function addPlay(kind, play)
	if not live or live.over then return end
	play = play or {}
	play.type = kind
	play.n = #live.plays + 1
	play.t = since()
	play.pd = period()
	play.ck = clock()
	play.sc = play.sc or {sb.HomeScore.Value, sb.AwayScore.Value}
	live.plays[play.n] = play
end

-- ===== positions =====
-- Field coordinates, the same as the website: x is 0 at Home's goal line and 240 at Away's, z is 0 to 188 across.
local function sample()
	local ball = BM.getPosition()
	local spots = {}
	for _, team in ipairs({"Home", "Away"}) do
		for _, p in ipairs(TM.players(team)) do -- the bench isn't included
			local root = p.Character and p.Character:FindFirstChild("HumanoidRootPart")
			local i = root and numberOf(p)
			if i then
				local x, z = root.Position.X - FIELD.MinX, root.Position.Z - FIELD.MinZ
				if x > -GOAL_DEPTH and x < FIELD.MaxX - FIELD.MinX + GOAL_DEPTH and z > -SIDELINE and z < FIELD.MaxZ - FIELD.MinZ + SIDELINE then
					live.roster[i][4] = isKeeper(p, sideOf(p)) and 1 or 0
					table.insert(spots, i)
					table.insert(spots, round(x))
					table.insert(spots, round(z))
				end
			end
		end
	end
	if ball then live.ball = {round(ball.X - FIELD.MinX), round(ball.Z - FIELD.MinZ), round(math.max(0, ball.Y - FIELD.FloorY))} end
	local b = live.ball or {120, 94, 0}
	local holder = BM.getHolder()
	table.insert(live.frames, {since(), period(), clock(), sb.HomeScore.Value, sb.AwayScore.Value, b[1], b[2], b[3], holder and numberOf(holder) or 0, spots})
	if #live.frames > KEEP_FRAMES then table.remove(live.frames, 1) end
end

-- ===== the live box score =====
local STATS = {"Points", "Assists", "fieldGoalsMade", "fieldGoalsAttempted", "Takes", "Interceptions", "turnovers", "Saves", "GoalsAllowed"}
local function readBox()
	for _, f in ipairs(statsFolder:GetChildren()) do
		local id = f:GetAttribute("UserId") or 0
		local team = f:FindFirstChild("Team") and f.Team.Value
		if id > 0 and (team == "Home" or team == "Away") then
			local p = Players:GetPlayerByUserId(id)
			local row = {f.PlayerName.Value, id, team == "Home" and "H" or "A", p and isKeeper(p, sideOf(p)) and 1 or 0}
			for _, name in ipairs(STATS) do
				local v = f:FindFirstChild(name)
				table.insert(row, v and v.Value or 0)
			end
			live.box[id] = row -- kept here, so someone who leaves stays in the box score
		end
	end
	local rows = {}
	for _, row in pairs(live.box) do table.insert(rows, row) end
	table.sort(rows, function(a, b) return a[2] < b[2] end)
	return rows
end

-- ===== sending =====
local function send(game_, url, key)
	local rows = readBox()
	local boxText = HttpService:JSONEncode(rows)
	local frames, plays = table.clone(game_.frames), {}
	for n = game_.got + 1, math.min(#game_.plays, game_.got + 100) do table.insert(plays, game_.plays[n]) end
	-- the last batch has to carry the last play
	local ending = game_.over and game_.got + #plays == #game_.plays
	local body = HttpService:JSONEncode({
		game = {home = game_.home, away = game_.away, job = game_.job},
		roster = game_.roster,
		frames = frames,
		plays = plays,
		box = (boxText ~= game_.boxSent or ending) and rows or nil,
		final = ending and game_.over or nil,
	})
	local ok, res = pcall(function()
		return HttpService:RequestAsync({
			Url = url .. "/v1/live/" .. game_.id,
			Method = "POST",
			Headers = {["Content-Type"] = "application/json", ["X-FBL-Game-Key"] = key},
			Body = body,
		})
	end)
	if ok and res.Success then
		local read, reply = pcall(HttpService.JSONDecode, HttpService, res.Body)
		if not read or type(reply) ~= "table" then return false end
		-- frames taken while the request was on its way stay for the next one
		local newest = #frames > 0 and frames[#frames][1] or -1
		while game_.frames[1] and game_.frames[1][1] <= newest do table.remove(game_.frames, 1) end
		game_.got = tonumber(reply.plays) or game_.got -- if the league server restarted, this goes back and they're sent again
		game_.boxSent = boxText
		return true, reply.ended or ending
	end
	-- a refusal from the league server itself names an error; its host's own error pages (during an update, say) don't
	local read, reply = pcall(function() return HttpService:JSONDecode(res.Body) end)
	local reason = ok and read and type(reply) == "table" and type(reply.error) == "string" and reply.error or nil
	local why = ok and ("the league server answered " .. res.StatusCode .. " " .. string.sub(res.Body, 1, 160)) or tostring(res)
	if reason and res.StatusCode >= 400 and res.StatusCode < 500 and res.StatusCode ~= 429 then
		if live == game_ and not game_.over then refused = true end
		if reason == "no_team" then
			print("[LiveCoverage] " .. game_.home .. " vs " .. game_.away .. " isn't a league game, so it isn't sent")
		else
			warn("[LiveCoverage] this game isn't shown live: " .. why)
		end
		return true, true -- it refused: trying again won't help
	end
	return false, why
end

local function run(game_, url, key)
	local wait_, lost = SEND_EVERY, 0
	while true do
		task.wait(wait_)
		if live ~= game_ and not game_.over then return end
		local ok, done = send(game_, url, key)
		if ok then
			if done then break end
			wait_, lost = SEND_EVERY, 0
		else
			lost += 1
			if lost == 3 then warn("[LiveCoverage] can't reach the league server: " .. tostring(done) .. ". Still trying.") end
			if game_.over and lost > 10 then break end
			wait_ = math.min(10, SEND_EVERY * 2 ^ lost)
		end
	end
	if live == game_ then live = nil end
end

local function start()
	local d = director()
	local setup = RS:FindFirstChild("LeagueSetup")
	if d.scrimmage or (setup and setup:GetAttribute("Season") == "Scrimmage") then return end
	if d.testAutoRestore ~= nil and not RunService:IsStudio() then return end
	local url, key = target()
	if not url then return end
	local job = string.sub(game.JobId ~= "" and game.JobId or "studio", 1, 6) -- the same ending the results report's game ID has
	shot, called = nil, nil
	live = {
		id = "live-" .. os.date("!%Y%m%d%H%M%S") .. "-" .. job, job = job, home = TeamNames.name("Home"), away = TeamNames.name("Away"),
		t0 = os.clock(), roster = {}, numbers = {}, frames = {}, plays = {}, box = {}, got = 0, boxSent = "", period = 0, over = nil,
	}
	print("[LiveCoverage] sending " .. live.home .. " vs " .. live.away)
	task.spawn(run, live, url, key)
end

local function finish(how)
	if not live or live.over then return end
	pcall(sample)
	if how == true then addPlay("final") end
	live.over = how
end

-- ===== what happened =====
local PERIODS = {"1st half", "2nd half", "Overtime"}
local function onState(_, new)
	if new == "PostGame" or new == "WaitingForPlayers" or new == "Intermission" then refused = false end
	-- every half starts with a TipOff, so a match that was refused must not start again at the next one
	if new == "TipOff" and not refused and (not live or live.over) then start() end
	if not live then return end
	if new == "Timeout" then
		addPlay("timeout", {text = "Timeout"})
	elseif new == "Halftime" then
		addPlay("period", {text = "Halftime"})
	elseif new == "PostGame" then
		finish(if director().noContest then "stopped" else true)
	elseif new == "WaitingForPlayers" or new == "Intermission" then
		finish("stopped")
	end
end

local function lastThrower()
	local rel = BM.getLastRelease()
	return rel and rel.player and numberOf(rel.player) or nil
end
local function onStat(p, stat)
	local me = live and not live.over and numberOf(p)
	if not me then return end
	local side = sideOf(p)
	if stat == "Saves" then
		shot = nil
		addPlay("save", {side = side, p = me, q = lastThrower()})
	elseif stat == "Interceptions" then
		addPlay("interception", {side = side, p = me, q = lastThrower()})
	elseif stat == "Takes" then
		local before = BM.getRecentHolders()[2]
		addPlay("takeaway", {side = side, p = me, q = before and before.player and numberOf(before.player) or nil})
	elseif stat == "fieldGoalsAttempted" then
		if director().state ~= "GoalScored" then shot = {p = me, side = side, at = os.clock()} end -- a goal is already in the log
	elseif stat == "turnovers" and director().state == "DeadBall" then -- the rest are the other half of a takeaway
		addPlay("turnover", {side = side, p = me, text = called and os.clock() - called.at < 15 and called.why or nil})
		called = nil
	end
end

-- a shot nobody scored or saved
local function missed(s)
	if shot ~= s then return end
	shot = nil
	addPlay("miss", {side = s.side, p = s.p})
end

OF.GoalScored:Connect(function(team, points, scorer, assister, own, dist)
	if not live then return end
	shot = nil
	local h, a = sb.HomeScore.Value, sb.AwayScore.Value -- the scoreboard changes a moment after this
	addPlay("goal", {side = team == "Home" and "H" or "A", p = scorer and numberOf(scorer) or nil, a = assister and numberOf(assister) or nil,
		pts = points, own = own or nil, dist = dist and round(dist, 0) or nil, sc = {h + (team == "Home" and points or 0), a + (team == "Away" and points or 0)}})
end)

local CALLS = {SelfPass = "Self pass", Traveling = "Traveling", Spiking = "Spiking", Deselecting = "Put the ball away", WallBall = "Wall ball",
	NotReturned = "Red line", Offsides = "Offsides", KeeperOut = "Keeper out of zone", BoxViolation = "In the keeper's box"}
for name, why in pairs(CALLS) do
	if OF[name] then OF[name]:Connect(function() called = {why = why, at = os.clock()} end) end
end
local function against(team, why)
	local side = (team == "Home" and "H") or (team == "Away" and "A") or sideOf(team)
	if side then addPlay("turnover", {side = side, text = why}) end
end
OF.ShotClockExpired:Connect(function(team) against(team, "Shot clock") end)
OF.DelayOfGame:Connect(function(offender) against(offender, "Delay of game") end)
OF.OutOfBounds:Connect(function(restart) against(restart == "Home" and "Away" or "Home", "Out of bounds") end)

-- One extra picture at the moment the ball leaves someone's hands, so shot maps know exactly where everyone stood.
BM.Released:Connect(function()
	if live and not live.over then pcall(sample) end
end)

BM.PossessionChanged:Connect(function(new)
	local s = shot
	if new and s then task.delay(0.2, missed, s) end -- the save is counted in this same moment
end)

-- GameDirector tells BallLog about every stat and every change of state. Listen in on both, then pass them on.
local function listen(name, fn)
	local original = BallLog[name]
	BallLog[name] = function(...)
		local ok, err = pcall(fn, ...)
		if not ok then warn("[LiveCoverage] " .. tostring(err)) end
		return original(...)
	end
end
listen("stat", onStat)
listen("state", onState)

local problem = nil
while true do
	task.wait(1 / FRAMES_A_SECOND)
	if live and not live.over then
		if period() ~= live.period then
			live.period = period()
			addPlay("period", {text = PERIODS[live.period] or "Overtime"})
		end
		if shot and os.clock() - shot.at > 5 then missed(shot) end
		local ok, err = pcall(sample)
		if not ok and tostring(err) ~= problem then
			problem = tostring(err)
			warn("[LiveCoverage] " .. problem)
		end
	end
end
