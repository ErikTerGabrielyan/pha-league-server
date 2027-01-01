-- The FBL League Server, run outside Studio: the real Main (patched), TeamManager, Franchises, Config, LeagueSetup, LeagueClipboard
-- and GameSaves. The ball (BallManager / Officiating / ShotClock) is a stand-in that tests move by hand.
local process = require("@lune/process")
local M = require("./roblox")
local R = require("@lune/roblox")
local A = {M = M}
local SRC, OUT = process.args[1], process.args[2] -- the arena's source folder, and build.luau's output
local S = SRC .. "/ServerScriptService/"

-- (every file is read up front: reading a file waits, and nothing here may wait on real time)
local files = {}
local function src(path) return assert(files[path], path) end
for _, n in {"GameDirector/Config.luau", "GameDirector/TeamManager.luau", "GameDirector/Franchises.luau", "GameDirector/Jerseys.luau", "GameDirector/Main.server.luau",
	"LeagueSetup.server.luau", "LeagueClipboard.server.luau"} do files[S .. n] = M.read(S .. n) end
for _, n in {OUT .. "/LeagueClipboard.luau", OUT .. "/Main.luau", "GameSaves.luau"} do files[n] = M.read(n) end
local smallGames = M.read("small-games.lua")

function A.server(opts)
	local sv = M.server(opts)
	sv.results, sv.stats, sv.posts, sv.callouts = {}, {}, {}, {}
	M.as(sv, function()
		local new, service = M.new, sv.service
		local RS, SSS, Teams = service("ReplicatedStorage"), service("ServerScriptService"), service("Teams")
		for _, t in {"Refs", "Home", "Away", "Fans", "Media"} do new("Team", t, Teams) end
		local sr = new("Folder", "ScoreboardRemotes", RS)
		local sb = new("Folder", "sbData", sr)
		for _, n in {"HomeScore", "AwayScore", "Minutes", "Seconds", "Quarter", "Period"} do new("IntValue", n, sb) end
		for _, n in {"HomeTeam", "AwayTeam"} do new("StringValue", n, sb) end
		for _, n in {"TimerChanged", "Clock"} do new("BoolValue", n, sb) end
		new("RemoteEvent", "Countdown", sr)
		for _, n in {"Home", "Away"} do sb[n .. "Team"].Value = n end
		local gs = new("Folder", "GameStats", RS)
		new("Folder", "PlayerStats", gs)
		local ex = new("Folder", "Example", gs)
		for _, n in {"Saves", "Points", "Assists", "Interceptions", "GoalsAllowed", "Takes", "MinutesOnField", "SecondsOnField", "turnovers", "fieldGoalsAttempted", "fieldGoalsMade", "PlusMinus"} do new("IntValue", n, ex) end
		for _, n in {"Team", "PlayerName"} do new("StringValue", n, ex) end
		local alert = new("RemoteEvent", "ExploiterAlert", RS)
		rawset(alert, "_sent", function(p, text)
			sv.said[p.Name] = sv.said[p.Name] or {}
			table.insert(sv.said[p.Name], text)
			if M.loud or M.chat then print(string.format("   %s %7.1f [to %s] %s", string.sub(opts.jobId, 1, 4), M.now, p.Name, text)) end
		end)
		new("Model", "TeamSelectRig", RS)
		local function teamName(t) local f = RS:FindFirstChild("GameDirector") local n = f and f:GetAttribute(t .. "Name") return (n and n ~= "") and n or t end
		new("ModuleScript", "TeamNames", RS, {Result = {name = teamName, sub = function(text) return text end}})
		local function module(name, parent, result) return new("ModuleScript", name, parent, type(result) == "string" and {Source = result} or {Result = result}) end

		local GD = new("Folder", "GameDirector", SSS)
		for _, n in {"Config", "TeamManager", "Franchises", "Jerseys"} do module(n, GD, src(S .. "GameDirector/" .. n .. ".luau")) end
		-- ball, referee and shot clock: stand-ins
		local BM = {PossessionChanged = M.signal(), Released = M.signal(), holder = nil, history = {}}
		sv.BM = BM
		function BM.getHolder() return BM.holder end
		function BM.getPosition() return R.Vector3.new(-262, 824, 114) end
		function BM.getBall() return BM.holder end
		function BM.getLastRelease() return nil end
		function BM.getRecentHolders() return BM.history end
		function BM.cleanup() BM.holder = nil end
		function BM.giveTo(p) local o = BM.holder BM.holder = p table.insert(BM.history, 1, {player = p, team = p and p.Team.Name}) BM.PossessionChanged:Fire(p, o) end
		function BM.tipOff() BM.holder = nil BM.tips = (BM.tips or 0) + 1 end
		function BM.spawnAt() end
		function BM.start() end
		local OF = {poss = nil, placed = nil}
		sv.OF = OF
		for _, n in {"BoxViolation", "DelayOfGame", "Deselecting", "GoalScored", "KeeperOut", "NotReturned", "Offsides", "OutOfBounds", "SelfPass", "ShotClockExpired", "Spiking", "Traveling", "WallBall"} do OF[n] = M.signal() end
		function OF.other(t) return t == "Home" and "Away" or "Home" end
		function OF.getPossession() return OF.poss end
		function OF.resetPossession() OF.poss = nil end
		function OF.behindMidline(_, z) return R.Vector3.new(-262, 824, z) end
		function OF.teleport(p, pos) if p.Character then p.Character:PivotTo(R.CFrame.new(pos)) end end
		function OF.ballToKeeper(t) OF.placed = t OF.poss = t local k = OF.getKeeper(t) if k then BM.giveTo(k) end end
		OF.dropToKeeper, OF.giveRestart = function(t) OF.ballToKeeper(t) end, function(t) OF.ballToKeeper(t) end
		for _, n in {"clearRestriction", "clearReturns", "resetMatch", "getRestriction", "setRestriction", "penalize", "grantKeeperGrace", "protectBall", "returnDirFor", "boxOfBody", "getKeeper"} do OF[n] = function() end end
		local SC = {getTeam = function() return nil end, getRemaining = function() return 30 end, isRunning = function() return false end}
		for _, n in {"pause", "resume", "set", "startFor", "reset", "start"} do SC[n] = function() end end
		module("BallManager", GD, BM) module("Officiating", OF and GD, OF) module("ShotClock", GD, SC)
		module("Announcer", GD, {Colors = setmetatable({}, {__index = function() return "c" end}), say = function(msg) table.insert(sv.callouts, msg) end})
		module("PublicStats", GD, setmetatable({}, {__index = function() return function() end end}))
		module("BallLog", GD, {state = function() end, stat = function() end, lagWarn = function() end})
		module("HotColdCircles", SSS, {set = function() end, flash = function() end})
		local mods = new("Folder", "Modules", SSS)
		module("AdminList", mods, setmetatable({}, {__index = function() return function() return false end end}))
		module("systemMessages", mods, {customMessage = function() end})
		-- what leaves the server at the end of a game
		module("LeagueStats", SSS, {recordGame = function(g) table.insert(sv.stats, g) end})
		module("LeagueResultsReporter", SSS, {send = function(p) table.insert(sv.results, p) end})
		module("LeagueServerLink", SSS, {post = function(path, body) table.insert(sv.posts, {path = path, body = body}) return true end})
		local setup = new("Script", "LeagueSetup", SSS, {Source = src(S .. "LeagueSetup.server.luau")})
		local clip = new("Script", "LeagueClipboard", SSS, {Source = src(opts.plain and S .. "LeagueClipboard.server.luau" or OUT .. "/LeagueClipboard.luau")})
		local main = new("Script", "Main", GD, {Source = src(opts.plain and S .. "GameDirector/Main.server.luau" or OUT .. "/Main.luau")})
		if not opts.plain and not opts.noSaves then module("GameSaves", GD, src("GameSaves.luau")) end
		sv.sb, sv.setup, sv.gd = sb, nil, nil
		if opts.small then -- as installed: on, off (must put everything back) and on again
			local before = {GD.Config.Source, clip.Source, setup.Source}
			sv.exec(new("Script", "small", nil, {Source = smallGames})) assert(setup.Source ~= before[3], "on")
			sv.exec(new("Script", "small", nil, {Source = smallGames})) assert(GD.Config.Source == before[1] and clip.Source == before[2] and setup.Source == before[3], "off")
			sv.exec(new("Script", "small", nil, {Source = smallGames}))
		end
		for _, s in {main, setup, clip} do sv.exec(s) end
	end)
	M.run(3)
	sv.D = sv.G.GameDirector
	sv.folder = sv.service("ReplicatedStorage").GameDirector
	sv.setup = sv.service("ReplicatedStorage").LeagueSetup
	sv.clip = sv.service("ReplicatedStorage").LeagueClipboard
	sv.TM = sv.require(sv.service("ServerScriptService").GameDirector.TeamManager)
	function sv.ask(remote, ...) -- a request from a player's panel
		local out
		local args = table.pack(...)
		M.as(sv, function() out = remote.Request.OnServerInvoke(table.unpack(args, 1, args.n)) end)
		M.run(0.3)
		return out
	end
	function sv.row(name) return sv.service("ReplicatedStorage").GameStats.PlayerStats:FindFirstChild(name) end
	function sv.last(p) local l = sv.said[p.Name] return l and l[#l] or "" end
	function sv.heard(p, text) for _, l in sv.said[p.Name] or {} do if l:find(text, 1, true) then return true end end return false end
	return sv
end

A.PEOPLE = {
	Home = {{"HomeTip", 101}, {"HomeLeft", 102}, {"HomeRight", 103}, {"HomeGK", 104}, {"HomeBench", 105}},
	Away = {{"AwayTip", 201}, {"AwayLeft", 202}, {"AwayRight", 203}, {"AwayGK", 204}, {"AwayBench", 205}},
}
function A.ref(sv) sv.ref = sv.join("RefOne", 900, "Refs") return sv.ref end
function A.people(sv, skip) -- everyone joins as a fan
	sv.p = sv.p or {}
	for _, side in {"Home", "Away"} do for _, x in A.PEOPLE[side] do if not (skip and skip[x[1]]) and not sv.p[x[1]] then sv.p[x[1]] = sv.join(x[1], x[2], "Fans") end end end
	M.run(1)
end
local function ok(r, what) assert(r and r.ok, what .. ": " .. tostring(r and r.err)) end
function A.setup(sv) -- the real League Game Setup and clipboard, pressed like a ref and two managers would
	for _, side in {"Home", "Away"} do for _, x in A.PEOPLE[side] do ok(sv.ask(sv.setup, sv.ref, "move", x[2], side), "move") end end
	ok(sv.ask(sv.setup, sv.ref, "setTeams", {Home = {key = "Philadelphia", kit = 2}, Away = {key = "Northern", kit = 1}}), "teams")
	for _, side in {"Home", "Away"} do
		local list = A.PEOPLE[side]
		ok(sv.ask(sv.setup, sv.ref, "setManager", side, list[5][2]), "manager") -- the manager is on the bench
		for i, slot in {"tip", "left", "right", "gk"} do ok(sv.ask(sv.clip, sv.p[list[5][1]], "setSlot", slot, list[i][2]), "slot") end
	end
end
function A.start(sv)
	ok(sv.ask(sv.setup, sv.ref, "startGame"), "start")
	assert(M.run(120, function() return sv.D.state == "Live" end), "never went live: " .. sv.D.state)
	M.run(1.5) -- (the code is made and the first save is in)
end
function A.game(opts) local sv = A.server(opts) A.ref(sv) A.people(sv) A.setup(sv) A.start(sv) return sv end
function A.to(sv, state, limit) assert(M.run(limit or 120, function() return sv.D.state == state end), "waited for " .. state .. ", still " .. sv.D.state) end
function A.hold(sv, name) M.as(sv, function() sv.BM.giveTo(sv.p[name]) sv.OF.poss = sv.p[name].Team.Name end) end
function A.goal(sv, name, pts)
	local p = sv.p[name]
	A.hold(sv, name)
	M.run(1)
	M.as(sv, function() sv.BM.holder = nil sv.D.pending = {kind = "goal", team = p.Team.Name, points = pts or 1, scorer = p} end)
	M.run(20, function() return sv.D.state == "GoalScored" end)
end
function A.play(sv, seconds) M.run(seconds) end
return A
