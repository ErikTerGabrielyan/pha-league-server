-- lune run test/run.luau <arena source folder> <build output> <build output on top of scheduled games> <scheduled-games build output>
-- A whole 1v1 with two people, on the arena's real scripts
local process = require("@lune/process")
local A = require("../../game-saves/test/arena")
local M = A.M
local SETUP, MAIN, INSTALL = M.read(process.args[2] .. "/LeagueSetup.luau"), M.read(process.args[2] .. "/Main.luau"), M.read(process.args[2] .. "/install.lua")
local CLIENT
local function eq(got, want, what) if got ~= want then error(string.format("%s: got %s, wanted %s", what, tostring(got), tostring(want)), 2) end end
local function ok(r) assert(r and r.ok, r and r.err) return r end
local function server(id)
	local sv = A.server({jobId = id, plain = true, build = function(sv, setup) setup._p.Source = SETUP sv.service("ServerScriptService").GameDirector.Main._p.Source = MAIN end})
	sv.boss = sv.join("RefOne", 900, "Refs")
	sv.p = {One = sv.join("One", 11, "Fans"), Two = sv.join("Two", 12, "Fans")}
	M.run(3)
	return sv
end
local Config
local sv = server("one")
Config = sv.require(sv.service("ServerScriptService").GameDirector.Config)
local was = {Config.MinPerSide, Config.MaxPerSide, Config.LeagueMinPlayers}
assert(sv.ask(sv.setup, sv.boss, "scrimStart").err:find("needs 10 players"), "4v4 still needs ten")
ok(sv.ask(sv.setup, sv.boss, "scrimSize", 1))
ok(sv.ask(sv.setup, sv.boss, "scrimCaptain", "Away", 11))
ok(sv.ask(sv.setup, sv.boss, "scrimStart"))
A.to(sv, "Live", 90)
eq(sv.p.One.Team.Name, "Away", "picked side") eq(sv.p.Two.Team.Name, "Home", "the other one")
eq(sv.TM.getKeeper("Home"), nil, "no keeper") eq(sv.TM.getKeeper("Away"), nil, "no keeper")
eq(sv.BM.tips, 1, "a tip-off")
A.goal(sv, "One", 9) A.to(sv, "Live", 60) eq(sv.sb.AwayScore.Value, 9, "goal") -- (7+ apart: no Last Attack)
-- a rule call, a timeout, halftime and the end all work with one player a side
A.hold(sv, "Two") M.run(0.5)
M.as(sv, function() sv.D.pending = {kind = "traveling", team = "Home", player = sv.p.Two, offense = "Home"} end)
M.run(2) A.to(sv, "Live", 60)
A.hold(sv, "Two") M.run(0.5) sv.say(sv.p.Two, "timeout") A.to(sv, "Timeout", 5) A.to(sv, "Live", 90)
A.hold(sv, "Two") M.as(sv, function() sv.D.remaining = 2 end) M.run(5) A.hold(sv, "One") -- (the Last Attack ends when the ball is lost)
A.to(sv, "Halftime", 30) A.to(sv, "Live", 400)
M.as(sv, function() sv.D.remaining = 2 sv.D.period = 2 end) A.to(sv, "PostGame", 60)
eq(#sv.results, 0, "nothing is reported") eq(#sv.stats, 0, "nothing is saved")
A.to(sv, "WaitingForPlayers", 120) M.run(1)
eq(Config.MinPerSide, was[1], "MinPerSide is back") eq(Config.MaxPerSide, was[2], "MaxPerSide is back") eq(Config.LeagueMinPlayers, was[3], "LeagueMinPlayers is back")
eq(sv.setup:GetAttribute("Season"), "Test Season", "season is back")
eq(#sv.errors, 0, "errors") for _, l in sv.lines do assert(not l:find("^WARN"), l) end
print("ok   a whole 1v1 with two people")
-- one of them leaves during the countdown, and a 2v2 still drafts
local b = server("two")
ok(b.ask(b.setup, b.boss, "scrimSize", 1)) ok(b.ask(b.setup, b.boss, "scrimStart"))
b.leave(b.p.Two) M.run(40) eq(b.D.state, "WaitingForPlayers", "called off")
b.p.Two = b.join("Two", 12, "Fans") for i = 3, 6 do b.p["P" .. i] = b.join("P" .. i, 10 + i, "Fans") end M.run(2)
ok(b.ask(b.setup, b.boss, "scrimSize", 2)) ok(b.ask(b.setup, b.boss, "scrimStart"))
A.to(b, "Draft", 60) A.to(b, "Live", 300)
eq(b.TM.count("Home"), 3, "2v2 home") eq(b.TM.count("Away"), 3, "2v2 away") assert(b.TM.getKeeper("Home"), "with a keeper")
eq(#b.errors, 0, "errors")
print("ok   called off when one leaves, and 2v2 is as before")
-- the installer
local top, src = process.args[3], process.args[4]
SETUP, CLIENT = M.read(top .. "/LeagueSetup.luau"), M.read(top .. "/Client.luau")
local from = {LeagueSetup = M.read(src .. "/LeagueSetup.luau"), Client = M.read(src .. "/Client.luau"), Main = M.read(process.args[1] .. "/ServerScriptService/GameDirector/Main.server.luau")}
local function place(id)
	local s = M.server({jobId = "edit", placeId = id, quiet = "."})
	local SSS, SG = s.service("ServerScriptService"), s.service("StarterGui")
	M.new("Script", "LeagueSetup", SSS, {Source = from.LeagueSetup, Enabled = true})
	M.new("Script", "Main", M.new("Folder", "GameDirector", SSS), {Source = from.Main, Enabled = true})
	M.new("LocalScript", "Client", M.new("ScreenGui", "LeagueSetupUI", SG), {Source = from.Client, Enabled = true})
	s.exec(M.new("Script", "install", nil, {Source = INSTALL}))
	return s, SSS, SG
end
local s1, a1, g1 = place(5)
eq(#s1.errors, 0, "install") assert(a1.LeagueSetup.Source == SETUP and a1.GameDirector.Main.Source == MAIN and g1.LeagueSetupUI.Client.Source == CLIENT, "installed scripts differ")
print("-- the next error is wanted: the live place")
local s2, a2 = place(81668714713302)
assert(#s2.errors == 1 and a2.LeagueSetup.Source == from.LeagueSetup, "the live place must not change")
print("ok   installer")
