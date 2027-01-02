-- lune run test/run.luau <arena source folder> <build output> <build output on top of scheduled games> <scheduled-games build output> [the earlier 1v1 install.lua]
-- A 1v1 with two people, every size with more players than fit, END and RESTART, on the arena's real scripts
local process = require("@lune/process")
local A = require("../../game-saves/test/arena")
local M = A.M
local CLIPS = M.read(process.args[2] .. "/LeagueClipboard.luau")
local SETUP, MAIN, INSTALL = M.read(process.args[2] .. "/LeagueSetup.luau"), M.read(process.args[2] .. "/Main.luau"), M.read(process.args[2] .. "/install.lua")
local function eq(got, want, what) if got ~= want then error(string.format("%s: got %s, wanted %s", what, tostring(got), tostring(want)), 2) end end
local function ok(r) assert(r and r.ok, r and r.err) return r end
local function sources(sv, setup) setup._p.Source = SETUP sv.service("ServerScriptService").GameDirector.Main._p.Source = MAIN sv.service("ServerScriptService").LeagueClipboard._p.Source = CLIPS end
local function server(id)
	local sv = A.server({jobId = id, plain = true, build = sources})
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
-- one of them leaves during the countdown
local b = server("two")
ok(b.ask(b.setup, b.boss, "scrimSize", 1)) ok(b.ask(b.setup, b.boss, "scrimStart"))
b.leave(b.p.Two) M.run(40) eq(b.D.state, "WaitingForPlayers", "called off") eq(#b.errors, 0, "errors")
print("ok   called off when one leaves")
-- ===== more players than fit =====
local function on(x, side) local n = {} for _, p in x.TM.players(side) do table.insert(n, p.Name) end table.sort(n) return n end
local function bench(x, side) local n = {} for _, p in x.TM.roster(side) do if p:GetAttribute("LeagueBench") then table.insert(n, p) end end return n end
local function crowd(x, n) for i = 1, n do local name = "P" .. i x.p[name] = x.join(name, 100 + i, "Fans") end M.run(2) end
local function right(x, size, when)
	local want = size == 1 and 1 or size + 1
	for _, side in {"Home", "Away"} do
		eq(#on(x, side), want, when .. ": " .. side .. " on the field")
		local gk = x.TM.getKeeper(side)
		if size == 1 then eq(gk, nil, when .. ": no keeper") else assert(gk and not gk:GetAttribute("LeagueBench") and gk.Team.Name == side, when .. ": a keeper on the field") end
	end
end
local function clean(x) eq(#x.errors, 0, "errors " .. tostring(x.errors[1])) for _, l in x.lines do assert(not l:find("^WARN"), l) end end
for size = 1, 4 do
	local x = A.server({jobId = "s" .. size, plain = true, build = sources})
	x.boss, x.p = x.join("RefOne", 900, "Refs"), {}
	crowd(x, 14)
	ok(x.ask(x.setup, x.boss, "scrimSize", size))
	ok(x.ask(x.setup, x.boss, "scrimCaptain", "Home", 101)) ok(x.ask(x.setup, x.boss, "scrimCaptain", "Away", 102))
	ok(x.ask(x.setup, x.boss, "scrimStart"))
	local cap = x.p.P1
	if size > 1 then
		A.to(x, "ScrimmageLineups", 300)
		eq(x.TM.count("Home"), 7, "shared out") eq(x.TM.count("Away"), 7, "shared out")
		eq(x.clip:GetAttribute("HomeLineupFull"), true, "the draft's picks are in the boxes")
		eq(#x.ask(x.clip, cap, "get").slots, size + 1, "boxes")
		eq(x.ask(x.clip, x.p.P3, "setSlot", "tip", 103).ok, false, "only the captain")
		if size == 2 then eq(x.ask(x.clip, cap, "setSlot", "right", 101).ok, false, "2v2 has no right box") end
		-- the captain starts a player from the bench in goal, and sits out
		local get = x.ask(x.clip, cap, "get").lineup
		local spare = {} for _, p in x.TM.roster("Home") do local used = false for _, id in get do used = used or id == p.UserId end if not used then table.insert(spare, p) end end
		ok(x.ask(x.clip, cap, "setSlot", "gk", spare[1].UserId))
		ok(x.ask(x.clip, cap, "setSlot", "tip", spare[2].UserId))
		A.to(x, "Live", 120) right(x, size, size .. "v" .. size .. " start")
		eq(x.TM.getKeeper("Home"), spare[1], "the clipboard's goalkeeper") eq(cap:GetAttribute("LeagueBench"), true, "the captain chose the bench")
		eq(x.setup:GetAttribute("HomeManager"), 101, "and still runs the clipboard")
		-- a sub: waits for a dead ball
		ok(x.ask(x.clip, cap, "setSlot", "tip", 101)) M.run(1) eq(cap:GetAttribute("LeagueBench"), true, "waits")
		M.as(x, function() x.D.pending = {kind = "traveling", team = "Home", player = spare[2], offense = "Home"} end)
		M.run(3) A.to(x, "Live", 60) eq(cap:GetAttribute("LeagueBench"), nil, "on") eq(spare[2]:GetAttribute("LeagueBench"), true, "off") right(x, size, "after a sub")
	else
		A.to(x, "Live", 120) right(x, 1, "1v1 start") eq(x.TM.count("Home"), 1, "the others watch")
	end
	-- a late player, and one who switches teams
	x.p.Late = x.join("Late", 300, "Fans") M.run(2)
	ok(x.ask(x.setup, x.boss, "move", 300, "Home")) M.run(2) eq(x.p.Late:GetAttribute("LeagueBench"), true, "late: bench") right(x, size, "late")
	ok(x.ask(x.setup, x.boss, "move", 300, "Away")) M.run(2) eq(x.p.Late:GetAttribute("LeagueBench"), true, "switched: bench") right(x, size, "switched")
	-- somebody on the field leaves: the bench fills in. Then the captain leaves: a teammate runs the clipboard
	if size > 1 then
		local who = on(x, "Away") for _, n in who do if n ~= "P2" then x.leave(x.p[n]) break end end
		A.hold(x, "P1") M.run(1)
		M.as(x, function() x.D.pending = {kind = "traveling", team = "Home", player = x.p.P1, offense = "Home"} end)
		M.run(3) A.to(x, "Live", 60) right(x, size, "one left")
		x.leave(cap) M.run(2) local id = x.setup:GetAttribute("HomeManager") assert(id ~= 101 and id ~= 0, "a new captain")
	end
	-- RESTART with the same size, then END: normal settings, and a league game has its four boxes again
	local seen = x.sb.HomeScore A.goal(x, on(x, "Away")[1], 2) assert(x.sb.AwayScore.Value > 0, "scored")
	eq(x.ask(x.setup, x.p.P5, "scrimStop", "end").ok, false, "only owners and refs")
	ok(x.ask(x.setup, x.boss, "scrimStop", "restart")) M.run(0.5)
	eq(x.D.state, "LeagueCountdown", "again") eq(x.sb.AwayScore.Value, 0, "a fresh score") eq(x.setup:GetAttribute("Scrimmage"), true, "still a scrimmage")
	A.to(x, "Live", 400) right(x, size, "restarted") eq(x.setup:GetAttribute("AwayManager"), 102, "the same captain")
	ok(x.ask(x.setup, x.boss, "scrimStop", "end")) M.run(1)
	eq(x.D.state, "WaitingForPlayers", "ended") eq(x.setup:GetAttribute("LeagueState"), "setup", "setup") eq(x.setup:GetAttribute("Scrimmage"), false, "over")
	eq(x.TM.count("Home") + x.TM.count("Away"), 0, "nobody on a team") eq(x.clip:GetAttribute("Slots"), "tip,left,right,gk", "league boxes")
	eq(x.ask(x.setup, x.boss, "scrimStop", "end").ok, false, "nothing to end")
	eq(#x.results + #x.stats, 0, "nothing counts") clean(x)
	for _, p in x.service("Players"):GetPlayers() do assert(not p:GetAttribute("LeagueBench"), p.Name .. " is still on a bench") end
	print(string.format("ok   %dv%d with 14 players", size, size))
end
-- END in every state it can be in
do
	local x = A.server({jobId = "end", plain = true, build = sources})
	x.boss, x.p = x.join("RefOne", 900, "Refs"), {}
	crowd(x, 9)
	local S = x.service("ServerScriptService").GameDirector
	local config = x.require(S.Config)
	local was = {config.MaxPerSide, config.LeagueMinPlayers, config.MinPerSide}
	ok(x.ask(x.setup, x.boss, "scrimSize", 2))
	local function until_(state)
		ok(x.ask(x.setup, x.boss, "scrimStart"))
		if state == "LeagueCountdown" or state == "ScrimmageCaptains" or state == "Draft" or state == "ScrimmageLineups" or state == "Positioning" then return A.to(x, state, 300) end
		A.to(x, "Live", 300)
		if state == "Live" then return end
		for _, side in {"Home", "Away"} do x.p[side] = x.TM.getCaptain(side) end
		if state == "GoalScored" then A.goal(x, "Home", 1)
		elseif state == "Timeout" then A.hold(x, "Home") M.run(0.5) x.say(x.p.Home, "timeout")
		elseif state == "PenaltyShot" then M.as(x, function() x.D.pending = {kind = "box", team = "Home", player = x.p.Home, offense = "Away", shooter = x.p.Away, hadBall = false, boxTeam = "Home"} end)
		elseif state == "RefControl" then M.as(x, function() x.D.requestRefControl(x.boss, "test") end)
		elseif state == "Halftime" or state == "PostGame" then
			A.goal(x, "Home", 9) A.to(x, "Live", 60)
			M.as(x, function() if state == "PostGame" then x.D.period = 2 end x.D.remaining = 1 end) A.hold(x, "Away") M.run(4) A.hold(x, "Home")
		end
		A.to(x, state, 60)
	end
	for _, state in {"LeagueCountdown", "ScrimmageCaptains", "Draft", "ScrimmageLineups", "Positioning", "Live", "GoalScored", "Timeout", "PenaltyShot", "RefControl", "Halftime", "PostGame"} do
		until_(state) M.run(0.3)
		ok(x.ask(x.setup, x.boss, "scrimStop", "end")) M.run(1)
		eq(x.D.state, "WaitingForPlayers", "ended from " .. state)
		eq(config.MaxPerSide, was[1], state) eq(config.LeagueMinPlayers, was[2], state) eq(config.MinPerSide, was[3], state)
		eq(x.D.official, false, state) eq(x.folder:GetAttribute("AutoRef"), true, state) eq(x.folder:GetAttribute("DR_Active"), false, state) eq(x.folder:GetAttribute("PG_Active"), false, state)
		for _, p in x.service("Players"):GetPlayers() do assert(not p:GetAttribute("GD_PenaltyFreeze"), state .. ": frozen") end
		M.run(5) eq(x.D.state, "WaitingForPlayers", "stays ended after " .. state)
	end
	clean(x) print("ok   END works in every state")
	-- an empty box: the game waits for that captain
	ok(x.ask(x.setup, x.boss, "scrimStart")) A.to(x, "ScrimmageLineups", 300)
	local boss = x.TM.getCaptain("Home")
	ok(x.ask(x.clip, boss, "setSlot", "left", 0)) M.run(50) eq(x.D.state, "ScrimmageLineups", "waits for the lineup")
	local free for _, p in x.TM.roster("Home") do local used = false for _, id in x.ask(x.clip, boss, "get").lineup do used = used or id == p.UserId end if not used then free = p end end
	ok(x.ask(x.clip, boss, "setSlot", "left", free.UserId)) M.run(2) eq(x.D.state, "Positioning", "goes on") A.to(x, "Live", 60) right(x, 2, "after waiting")
	clean(x) print("ok   waits for an empty box")
end
-- a league game: same as always, and END doesn't touch it
do
	local x = A.game({jobId = "league", plain = true, build = sources})
	eq(#on(x, "Home"), 4, "four on") eq(#bench(x, "Home"), 1, "one on the bench") eq(x.clip:GetAttribute("Slots"), "tip,left,right,gk", "boxes")
	eq(x.ask(x.setup, x.ref, "scrimStop", "end").ok, false, "a league game can't be ended") M.as(x, function() x.D.scrimStop = "end" end) M.run(2) eq(x.D.state, "Live", "goes on")
	clean(x) print("ok   a league game is as before")
end
-- the installer: on top of scheduled games, and on top of the earlier 1v1 installer too (if given)
local top, src, EARLIER = process.args[3], process.args[4], process.args[5] and M.read(process.args[5])
local root = process.args[1]
local from = {LeagueSetup = M.read(src .. "/LeagueSetup.luau"), Client = M.read(src .. "/Client.luau"), Main = M.read(root .. "/ServerScriptService/GameDirector/Main.server.luau"),
	LeagueClipboard = M.read(root .. "/ServerScriptService/LeagueClipboard.server.luau"), ClipboardUI = M.read(root .. "/StarterGui/ClipboardUI/Client.client.luau")}
local want = {} for name in from do want[name] = M.read(top .. "/" .. name .. ".luau") end
local function place(id, before)
	local s = M.server({jobId = "edit", placeId = id, quiet = "."})
	local SSS, SG, at = s.service("ServerScriptService"), s.service("StarterGui"), {}
	at.LeagueSetup = M.new("Script", "LeagueSetup", SSS)
	at.LeagueClipboard = M.new("Script", "LeagueClipboard", SSS)
	at.Main = M.new("Script", "Main", M.new("Folder", "GameDirector", SSS))
	at.Client = M.new("LocalScript", "Client", M.new("ScreenGui", "LeagueSetupUI", SG))
	at.ClipboardUI = M.new("LocalScript", "Client", M.new("ScreenGui", "ClipboardUI", SG))
	for name, x in at do x.Source = from[name] x.Enabled = true end
	if before then s.exec(M.new("Script", "earlier", nil, {Source = before})) end
	s.exec(M.new("Script", "install", nil, {Source = INSTALL}))
	return s, at
end
for _, before in {false, EARLIER} do
	local s1, at = place(5, before or nil)
	eq(#s1.errors, 0, "install " .. tostring(s1.errors[1]))
	for name, x in at do assert(x.Source == want[name], name .. " differs") end
end
print("-- the next error is wanted: the live place")
local s2, at2 = place(81668714713302)
assert(#s2.errors == 1 and at2.LeagueSetup.Source == from.LeagueSetup, "the live place must not change")
print("ok   installer" .. (EARLIER and ", also after the earlier one" or ""))
