-- A stand-in for the FBL League Server place, just big enough to run the real LiveCoverage script: a simple game is
-- played by the same calls GameDirector makes (BallManager / Officiating signals, BallLog.stat, BallLog.state).
-- lune run arena.luau <server url> <game key> [speed] [minutes per half]
local fs = require("@lune/fs")
local luau = require("@lune/luau")
local net = require("@lune/net")
local process = require("@lune/process")
local serde = require("@lune/serde")
local task = require("@lune/task")

local URL, KEY = process.args[1], process.args[2]
local SPEED, HALF = tonumber(process.args[3]) or 1, (tonumber(process.args[4]) or 10) * 60
local MODE = process.args[5] or "" -- "scrimmage": a game that must not be sent; "casual": teams the league server refuses; a .json file: one play to act out (see play.py)
local began = os.clock()
local function clock() return (os.clock() - began) * SPEED end
local function wait_(n) return task.wait((n or 0) / SPEED) end

-- ===== just enough Roblox =====
local Node = {}
Node.__index = Node
local function node(name, props, children)
	local n = setmetatable(props or {}, Node)
	n.Name, n.attrs, n.kids = name, {}, children or {}
	return n
end
function Node:FindFirstChild(name) for _, k in self.kids do if k.Name == name then return k end end return nil end
Node.WaitForChild = Node.FindFirstChild
function Node:GetChildren() return table.clone(self.kids) end
function Node:GetAttribute(k) return self.attrs[k] end
function Node:SetAttribute(k, v) self.attrs[k] = v end
function Node:IsA(c) return self.class == c end
local function signal()
	local s = { fns = {} }
	function s:Connect(fn) table.insert(self.fns, fn) end
	function s:Fire(...) for _, fn in self.fns do task.spawn(fn, ...) end end
	return s
end
local function value(name, v) return node(name, { Value = v }) end
local function module(name, result) return node(name, { result = result }) end

local Teams = { Home = { Name = "Home" }, Away = { Name = "Away" } }
local players = {}
local function player(name, id, team, slot)
	local root = { Name = "HumanoidRootPart", Position = { X = -262.8, Y = 824, Z = 114.5 }, CFrame = { LookVector = { X = 1, Y = 0, Z = 0 } } }
	local p = node(name, { class = "Player", UserId = id, Team = Teams[team], Character = node("char", {}, { root }), slot = slot, root = root, phase = id % 7 })
	table.insert(players, p)
	return p
end
local names = { Home = { { "GoatedErik", 5001 }, { "HomeTwo", 5002 }, { "HomeThree", 5003 }, { "HomeKeeper", 5004 }, { "HomeBench", 5005 } }, Away = { { "AwayOne", 6001 }, { "AwayTwo", 6002 }, { "AwayThree", 6003 }, { "AwayKeeper", 6004 } } }
for team, list in names do for i, n in list do player(n[1], n[2], team, i) end end
local byName = {}
for _, p in players do byName[p.Name] = p end
byName.HomeBench:SetAttribute("LeagueBench", true)
local keepers = { Home = byName.HomeKeeper, Away = byName.AwayKeeper }

local sb = node("sbData")
sb.kids = { value("Minutes", 0), value("Seconds", 0), value("HomeScore", 0), value("AwayScore", 0) }
for _, k in sb.kids do sb[k.Name] = k end
local statsFolder = node("PlayerStats")
local Config = { Field = { FloorY = 821.4, MinX = -382.8, MaxX = -142.8, MinZ = 20.5, MaxZ = 208.6 } }
local BM = { PossessionChanged = signal(), Released = signal() }
local ball, holder, release, history = { X = -262.8, Y = 822.4, Z = 114.5 }, nil, nil, {}
function BM.getPosition() return holder and holder.root.Position or ball end
local function V(x, y, z) return { X = x, Y = y, Z = z, Magnitude = math.sqrt(x * x + y * y + z * z), vector = true } end
local was, speed = nil, V(0, 0, 0) -- the ball's speed, measured as it moves
function BM.getBall()
	local b = BM.getPosition()
	return node("Flickball", {}, { node("Handle", { Position = V(b.X, b.Y, b.Z), AssemblyLinearVelocity = speed }) })
end
function BM.getHolder() return holder end
function BM.getLastRelease() return release end
function BM.getRecentHolders() return history end
local OF = {}
for _, s in { "GoalScored", "OutOfBounds", "ShotClockExpired", "BoxViolation", "DelayOfGame", "Offsides", "KeeperOut", "SelfPass", "Traveling", "WallBall", "Deselecting", "Spiking", "NotReturned" } do OF[s] = signal() end
local TM = { getKeeper = function(t) return keepers[t] end }
function TM.players(t)
	local out = {}
	for _, p in players do if p.Team.Name == t and not p:GetAttribute("LeagueBench") then table.insert(out, p) end end
	return out
end
local passed = { stat = 0, state = 0 }
local BallLog = { stat = function() passed.stat += 1 end, state = function() passed.state += 1 end } -- the originals must still be called
local TeamNames = { name = function(t) if MODE == "casual" then return t == "Home" and "Lakeside Labradors" or "Atlantic Astros" end return t == "Home" and "Philadelphia Phantoms" or "Northern Nightmares" end }

local GD = node("GameDirector", {}, { module("Config", Config), module("BallManager", BM), module("Officiating", OF), module("TeamManager", TM), module("BallLog", BallLog) })
local setup = node("LeagueSetup")
setup:SetAttribute("Season", MODE == "scrimmage" and "Scrimmage" or "Test Season")
local test = node("LeagueServerTest", { Value = KEY })
test:SetAttribute("Url", URL)
local requests = 0
local services = {
	HttpService = {
		JSONEncode = function(_, v) return serde.encode("json", v) end,
		JSONDecode = function(_, v) return serde.decode("json", v) end,
		GetSecret = function() error("no secrets here") end,
		RequestAsync = function(_, r)
			requests += 1
			local res = net.request({ url = r.Url, method = r.Method, headers = r.Headers, body = r.Body })
			return { Success = res.ok, StatusCode = res.statusCode, Body = res.body }
		end,
	},
	Players = { PlayerRemoving = signal(), GetPlayers = function() return players end, GetPlayerByUserId = function(_, id) for _, p in players do if p.UserId == id then return p end end return nil end },
	ReplicatedStorage = node("RS", {}, { module("TeamNames", TeamNames), node("ScoreboardRemotes", {}, { sb }), node("GameStats", {}, { statsFolder }), setup }),
	RunService = { IsStudio = function() return true end },
	ServerScriptService = node("SSS", {}, { GD }),
	ServerStorage = node("SS", {}, { test }),
}
local remote -- what LiveCoverageCamera talks to
local env = {
	game = { JobId = "abc123de-0000", GetService = function(_, n) return services[n] end },
	require = function(m) return m.result end,
	task = { wait = wait_, spawn = task.spawn, delay = function(n, ...) return task.delay(n / SPEED, ...) end },
	os = { clock = clock, date = os.date, time = os.time },
	Instance = { new = function(class) remote = node(class) remote.OnServerEvent = signal() return remote end },
	typeof = function(v) if type(v) == "table" and v.vector then return "Vector3" end return type(v) == "table" and getmetatable(v) == Node and "Instance" or typeof(v) end,
	_G = {},
}
local Director = { state = "Positioning", period = 0 }
env._G.GameDirector = Director
local source = fs.readFile("../roblox/LiveCoverage.server.luau")
task.spawn(luau.load(luau.compile(source), { debugName = "LiveCoverage", environment = env }))

-- ===== a simple game, told the way GameDirector tells it =====
local function setState(new)
	local old = Director.state
	Director.state = new
	pcall(BallLog.state, old, new)
end
local function addStat(p, stat, n)
	local f = statsFolder:FindFirstChild(p.Name)
	if not f then
		f = node(p.Name, { PlayerName = value("PlayerName", p.Name), Team = value("Team", p.Team.Name) })
		f.kids = { f.Team }
		for _, s in { "Points", "Assists", "fieldGoalsMade", "fieldGoalsAttempted", "Takes", "Interceptions", "turnovers", "Saves", "GoalsAllowed" } do table.insert(f.kids, value(s, 0)) end
		f:SetAttribute("UserId", p.UserId)
		table.insert(statsFolder.kids, f)
	end
	f:FindFirstChild(stat).Value += n or 1
	pcall(BallLog.stat, p, stat, n or 1)
end
local function give(p)
	local old = holder
	holder = p
	if p then table.insert(history, 1, { player = p, team = p.Team.Name }) end
	BM.PossessionChanged:Fire(p, old)
end
local function throw(p)
	release = { player = p, team = p.Team.Name, time = clock() }
	ball = { X = p.root.Position.X, Y = 824, Z = p.root.Position.Z }
	holder = nil
	BM.Released:Fire(p, ball)
end
local function other(t) return t == "Home" and "Away" or "Home" end
local function dist(a, b) return math.sqrt((a.X - b.X) ^ 2 + (a.Z - b.Z) ^ 2) end
local function fly(to, speed) -- the ball crosses the field
	local from = ball
	local n = math.max(1, math.floor(dist(from, to) / speed * 20))
	for i = 1, n do
		ball = { X = from.X + (to.X - from.X) * i / n, Y = 824 + math.sin(math.pi * i / n) * 5, Z = from.Z + (to.Z - from.Z) * i / n }
		wait_(0.05)
	end
end
local running, left = false, HALF
task.spawn(function() -- the clock, and everyone moving
	local at = clock()
	while string.sub(MODE, -5) ~= ".json" do
		task.wait(0.05)
		local dt = math.min(0.5, clock() - at)
		at = clock()
		if running then
			left -= dt
			local shown = math.max(0, math.floor((Director.period - 1) * HALF + HALF - left))
			sb.Minutes.Value, sb.Seconds.Value = shown // 60, shown % 60
		end
		local b = BM.getPosition()
		for _, p in players do
			local s, pos = p.Team.Name == "Home" and 1 or -1, p.root.Position
			local tx, tz
			if p == keepers[p.Team.Name] then tx, tz = -262.8 - s * 115, 114.5 + math.clamp((b.Z - 114.5) * 0.3, -9, 9)
			elseif p == holder then tx, tz = pos.X + s * 20, 114.5 + math.sin(at + p.phase) * 60
			else tx, tz = b.X + ({ -30, 25, 5 })[p.slot % 3 + 1] * s, 114.5 + ({ -50, 0, 50 })[p.slot % 3 + 1] + math.sin(at * 0.6 + p.phase) * 15 end
			local d = math.max(0.01, dist(pos, { X = tx, Z = tz }))
			local step = math.min(d, 18 * dt)
			p.root.Position = { X = math.clamp(pos.X + (tx - pos.X) / d * step, -381, -144), Y = 824, Z = math.clamp(pos.Z + (tz - pos.Z) / d * step, 22, 207) }
		end
	end
end)
local function goalOf(t) return { X = t == "Home" and -384 or -141.6, Y = 824, Z = 114.5 } end -- the goal this team defends
local function fielders(t) local o = TM.players(t) table.remove(o, table.find(o, keepers[t]) :: number) return o end
local tally = { goal = 0, save = 0, miss = 0, takeaway = 0, interception = 0, turnover = 0 }

local function kickoff(t)
	setState("TipOff")
	wait_(2)
	setState("Live")
	running = true
	give(fielders(t)[1])
end
local function play()
	wait_(1 + math.random() * 2)
	local p = holder
	local t, r = p.Team.Name, math.random()
	local d = dist(p.root.Position, goalOf(other(t)))
	if p ~= keepers[t] and (d < 85 and r < 0.6) then
		throw(p)
		local out = math.random()
		if out < 0.4 then
			local pts = d > 68 and 3 or 1
			local target = goalOf(other(t))
			addStat(p, "fieldGoalsAttempted")
			fly({ X = target.X + (t == "Home" and 8 or -8), Z = 114.5 + math.random(-8, 8) }, 90)
			wait_(0.5)
			local before = history[2]
			local assist = before and before.team == t and before.player ~= p and before.player or nil
			OF.GoalScored:Fire(t, pts, p, assist, false, d)
			running = false
			setState("GoalScored")
			sb[t .. "Score"].Value += pts
			addStat(p, "Points", pts)
			addStat(p, "fieldGoalsMade")
			if assist then addStat(assist, "Assists") end
			addStat(keepers[other(t)], "GoalsAllowed", pts)
			tally.goal += 1
			wait_(4)
			setState("Live")
			running = true
			give(keepers[other(t)])
		elseif out < 0.8 then
			addStat(p, "fieldGoalsAttempted")
			fly(keepers[other(t)].root.Position, 90)
			give(keepers[other(t)])
			addStat(keepers[other(t)], "Saves")
			tally.save += 1
		else
			addStat(p, "fieldGoalsAttempted")
			fly({ X = goalOf(other(t)).X, Z = 114.5 + 30 }, 90)
			give(fielders(other(t))[math.random(1, 3)])
			tally.miss += 1
		end
	elseif r < 0.7 then
		local mates = fielders(t)
		local to = mates[math.random(1, #mates)]
		if to == p then return end
		throw(p)
		if math.random() < 0.15 then
			local thief = fielders(other(t))[math.random(1, 3)]
			fly(thief.root.Position, 60)
			give(thief)
			addStat(thief, "Interceptions")
			tally.interception += 1
		else
			fly(to.root.Position, 60)
			give(to)
		end
	elseif r < 0.8 then
		local thief = fielders(other(t))[math.random(1, 3)]
		give(thief)
		addStat(thief, "Takes")
		addStat(p, "turnovers")
		tally.takeaway += 1
	elseif r < 0.84 then
		OF.Traveling:Fire(t, p)
		wait_(0.1)
		running = false
		setState("DeadBall")
		addStat(p, "turnovers")
		tally.turnover += 1
		wait_(3)
		setState("Live")
		running = true
		give(keepers[other(t)])
	end
end

-- Act out one play from a file, so a replay can be made from a known movement. Each line of the file is one moment:
-- {seconds, holder, ball {x, z, height}, ball speed {x, z, up}, people {{x, z, height, facing, camera facing, pitch, offset x, z, up, fov}, ...}}
if string.sub(MODE, -5) == ".json" then
	local film = serde.decode("json", fs.readFile(MODE))
	local F = Config.Field
	local function dir(yaw, pitch) local y, p = math.rad(yaw), math.rad(pitch) return V(math.sin(y) * math.cos(p), math.sin(p), math.cos(y) * math.cos(p)) end
	TeamNames.name = function(t) return film[t] end
	table.clear(players)
	for _, r in film.roster do
		local p = player(r[1], r[2], r[3] == "H" and "Home" or "Away", 1)
		if r[4] == 1 then keepers[p.Team.Name] = p end
	end
	running = false
	Director.period, sb.Minutes.Value, sb.HomeScore.Value, sb.AwayScore.Value = 2, 18, film.score[1], film.score[2]
	local function show(f)
		ball, speed = V(f[3][1] + F.MinX, f[3][3] + F.FloorY, f[3][2] + F.MinZ), V(f[4][1], f[4][3], f[4][2])
		for i, q in f[5] do
			local p = players[i]
			p.root.Position = V(q[1] + F.MinX, q[3] + F.FloorY, q[2] + F.MinZ)
			p.root.CFrame = { LookVector = dir(q[4], 0) }
			if remote:GetAttribute("On") and q[5] then remote.OnServerEvent:Fire(p, dir(q[5], q[6]), V(q[7], q[9], q[8]), q[10]) end
		end
		local now = players[f[2]]
		if now ~= holder then
			if holder then release = { player = holder, team = holder.Team.Name, time = clock() } end
			give(now)
		end
		BM.getPosition = function() return ball end
	end
	show(film.frames[1])
	setState("TipOff")
	setState("Live")
	local t0, done, n = clock(), false, 1
	while n < #film.frames do
		while film.frames[n + 1] and film.frames[n + 1][1] <= clock() - t0 do n += 1 end
		sb.Seconds.Value = 12 + math.min(math.floor(clock() - t0), math.floor(film.goal.t))
		show(film.frames[n])
		if not done and clock() - t0 >= film.goal.t then
			done = true
			local g = film.goal
			OF.GoalScored:Fire("Home", g.pts, players[g.p], players[g.a], false, g.dist)
			setState("GoalScored")
			sb.HomeScore.Value += g.pts
		end
		task.wait()
	end
	setState("PostGame") -- a golden goal ends the match at once: the close-up must still arrive
	task.wait(8)
	process.exit(0)
end

Director.period = 1
kickoff("Home")
while left > 0 do play() end
running = false
setState("Halftime")
wait_(8)
byName.HomeBench:SetAttribute("LeagueBench", nil) -- a sub at the half
byName.HomeThree:SetAttribute("LeagueBench", true)
byName.HomeBench.slot = 3
Director.period = 2
left = HALF
kickoff("Away")
while left > 0 do play() end
running = false
setState("PostGame")
task.wait(4)
assert(passed.stat > 0 and passed.state > 0, "BallLog no longer hears from GameDirector")
print(serde.encode("json", { requests = requests, home = sb.HomeScore.Value, away = sb.AwayScore.Value, tally = tally, seconds = math.floor(clock()) }))
process.exit(0)
