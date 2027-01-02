-- lune run test/run.luau <arena source folder> <build output>: the jersey rule on the arena's real scripts
local process = require("@lune/process")
local W = require("../../scheduled-games/test/world")
local A, ok, eq, yes, at = W.A, W.ok, W.eq, W.yes, W.at
local M = A.M
local STYLE = {}
local function style(sv, side) -- what the side wears: its uniform's style, and that the players really have it on
	local team
	for _, t in M.raw.decode(sv.D and sv.service("ReplicatedStorage").GameDirector:GetAttribute("TS_Teams")) do if t.key == at(sv, side .. "Team") then team = t end end
	local kit = team.kits[at(sv, side .. "Kit")]
	local on = sv.TM.KitOverride[side]
	yes(on and on.shirt == kit[2] and on.pants == kit[3], side .. " wears something else than the panel says")
	return kit[4], team
end
local function kitOf(team, s) for i, k in team.kits do if k[4] == s then return i end end error(team.key .. " has no " .. s) end
local function wear(sv, who, side, s) local _, t = style(sv, side) local r = sv.ask(sv.setup, who, "setTeams", {[side] = {key = t.key, kit = kitOf(t, s)}}) M.run(1) return r end
local function both(sv, h, a, when) eq(style(sv, "Home"), h, when .. ": home") eq(style(sv, "Away"), a, when .. ": away") end
local function clean(sv) eq(#sv.errors, 0, "errors " .. tostring(sv.errors[1])) for _, l in sv.lines do yes(not l:find("^WARN"), l) end end
local function start(minutes) W.league(W.epoch() + minutes * 60000) return W.L(), W.server("a") end

-- a league server from before the rule, and a normal game: home and away, and nobody can change it
do
	local L, sv = start(30)
	W.everyone(sv) W.load(sv, "g1") M.run(1)
	both(sv, "home", "away", "loaded")
	yes(not wear(sv, sv.ref, "Home", "away").ok, "a ref can't change it") yes(not wear(sv, sv.p.PhiOwner, "Home", "away").ok, "nor the owner")
	both(sv, "home", "away", "after trying")
	-- the clash rule on the server: the away team in its home jersey
	L.games.g1.jerseys = {home = "home", away = "home"} M.run(25)
	both(sv, "home", "home", "changed by the schedule") yes(not wear(sv, sv.p.EdmOwner, "Away", "away").ok, "locked to it")
	L.games.g1.jerseys = {home = "home", away = "no such thing"} M.run(25) both(sv, "home", "away", "a word it doesn't know")
	L.games.g1.jerseys = {home = "home", away = "alternate"} M.run(25) both(sv, "home", "away", "a team without an alternate")
	clean(sv) print("ok   a normal league game is locked to the schedule's jerseys")
end
-- primetime
do
	local L, sv = start(30)
	L.games.g2.primetime, L.games.g2.jerseys = true, {home = "home", away = "away"}
	local boss = sv.join("TorOwner", 300, "Fans") M.run(4)
	W.load(sv, "g2") M.run(1)
	both(sv, "home", "away", "start") eq(at(sv, "Primetime"), true, "flag")
	ok(wear(sv, boss, "Home", "nightlights"), "alternate") both(sv, "nightlights", "away", "picked")
	yes(not wear(sv, boss, "Home", "away").ok, "not the away jersey at home") yes(not wear(sv, boss, "Away", "home").ok, "not the other team's")
	M.run(45) both(sv, "nightlights", "away", "the pick stays")
	ok(wear(sv, boss, "Home", "home"), "back") ok(wear(sv, boss, "Home", "nightlights"), "again")
	L.games.g2.alike = {{"alternate", "away"}, {"home", "home"}} M.run(25) both(sv, "nightlights", "away", "what they have on stays")
	ok(wear(sv, boss, "Home", "home"), "clear of the other team")
	yes(wear(sv, boss, "Home", "nightlights").err:find("looks too much like"), "looks like the other team") both(sv, "home", "away", "refused")
	-- Kyoto at home: the league's own pair is on the list, and stays allowed
	L.games.g2.alike = {{"home", "away"}} M.run(25) both(sv, "home", "away", "assigned")
	ok(wear(sv, boss, "Home", "nightlights"), "its alternate is clear") ok(wear(sv, boss, "Home", "home"), "and back to home")
	L.games.g2.alike = nil M.run(25) ok(wear(sv, boss, "Home", "nightlights"), "allowed again")
	L.games.g2.primetime = false M.run(25) both(sv, "home", "away", "no longer primetime")
	L.games.g2.primetime, L.games.g2.jerseys = true, {home = "alternate", away = "away"} M.run(25) both(sv, "nightlights", "away", "picked beforehand")
	ok(wear(sv, boss, "Home", "home"), "its normal one is fine too")
	ok(wear(sv, boss, "Home", "nightlights"), "alternate") ok(sv.ask(sv.setup, sv.ref, "schedUnload"), "unload") M.run(1)
	both(sv, "home", "away", "unloaded") eq(at(sv, "Primetime"), false, "flag off")
	clean(sv) print("ok   a primetime game allows an alternate")
end
-- by hand, and the season Scrimmage
do
	local _, sv = start(30)
	W.everyone(sv)
	for side, n in {Home = {"HomeTip", "HomeLeft", "HomeRight", "HomeGK", "PhiOwner"}, Away = {"AwayTip", "AwayLeft", "AwayRight", "AwayGK", "EdmOwner"}} do for _, x in n do ok(sv.ask(sv.setup, sv.ref, "move", W.PEOPLE[x], side), x) M.run(0.3) end end
	ok(sv.ask(sv.setup, sv.ref, "setTeams", {Home = {key = "Toronto", kit = 3}, Away = {key = "Edmonton", kit = 1}}), "teams") M.run(1)
	both(sv, "home", "away", "a new team gets its league jersey")
	ok(sv.ask(sv.setup, sv.ref, "setSeason", "Scrimmage"), "season") M.run(1)
	ok(wear(sv, sv.ref, "Home", "nightlights"), "free") ok(wear(sv, sv.ref, "Away", "home"), "free") both(sv, "nightlights", "home", "scrimmage")
	ok(sv.ask(sv.setup, sv.ref, "setSeason", "Test Season"), "season") M.run(1) both(sv, "home", "away", "back to a league game")
	-- a captain scrimmage keeps the picked ones, also after RESTART, and the next one starts in home and away
	ok(sv.ask(sv.setup, sv.ref, "setSeason", "Scrimmage"), "season") M.run(1) ok(wear(sv, sv.ref, "Home", "nightlights"), "free")
	ok(sv.ask(sv.setup, sv.ref, "scrimSize", 1), "size") ok(sv.ask(sv.setup, sv.ref, "scrimStart"), "start")
	A.to(sv, "Live", 90) both(sv, "nightlights", "away", "playing")
	ok(sv.ask(sv.setup, sv.ref, "scrimStop", "restart"), "restart") M.run(2) A.to(sv, "Live", 90) both(sv, "nightlights", "away", "restarted")
	ok(sv.ask(sv.setup, sv.ref, "scrimStop", "end"), "end") A.to(sv, "WaitingForPlayers", 30) M.run(2) both(sv, "home", "away", "the next one")
	clean(sv) print("ok   games by hand, and free scrimmages")
end
-- the old jersey chat commands: what Workspace.JerseyCommands.homeawayc does with "!away"
do
	local _, sv = start(30)
	W.everyone(sv)
	local fan = sv.join("Watcher", 777, "Fans") M.run(3)
	local OLD = "http://www.roblox.com/asset/?id=3273911437"
	local function command(p)
		M.as(sv, function()
			for _, c in {"Shirt", "Pants"} do if not p.Character:FindFirstChildOfClass(c) then M.new(c, c, p.Character, {}) end end
			p.Character:FindFirstChildOfClass("Shirt").ShirtTemplate = OLD
			p.Character:FindFirstChildOfClass("Pants").PantsTemplate = OLD
		end)
		M.run(0.2)
		return p.Character:FindFirstChildOfClass("Shirt").ShirtTemplate == OLD and p.Character:FindFirstChildOfClass("Pants").PantsTemplate == OLD
	end
	W.load(sv, "g1") M.run(2)
	local function right(p, side) local k = sv.TM.KitOverride[side] eq(p.Character:FindFirstChildOfClass("Shirt").ShirtTemplate, "rbxassetid://" .. k.shirt, "shirt") eq(p.Character:FindFirstChildOfClass("Pants").PantsTemplate, "rbxassetid://" .. k.pants, "pants") end
	yes(not command(sv.p.HomeTip), "set up: no") right(sv.p.HomeTip, "Home") yes(not command(sv.p.AwayTip), "set up: no") right(sv.p.AwayTip, "Away")
	yes(command(fan), "a fan may")
	M.as(sv, function() sv.p.HomeTip:LoadCharacter() end) M.run(3) yes(not command(sv.p.HomeTip), "after a respawn") right(sv.p.HomeTip, "Home")
	W.lineup(sv, "Home", "PhiOwner") W.lineup(sv, "Away", "EdmOwner") ok(sv.ask(sv.setup, sv.ref, "startGame"), "start") A.to(sv, "Live", 120)
	yes(not command(sv.p.AwayTip), "playing: no") right(sv.p.AwayTip, "Away") yes(command(fan), "a fan may")
	local _, s = start(30)
	W.everyone(s) W.load(s, "g1") ok(s.ask(s.setup, s.ref, "schedUnload"), "unload") ok(s.ask(s.setup, s.ref, "setSeason", "Scrimmage"), "season") M.run(2)
	sv = s yes(command(s.p.HomeTip), "a scrimmage: yes")
	clean(s) print("ok   the old chat commands change nobody in a league game")
end
-- the installer
local function read(p) return M.read(process.args[2] .. "/" .. p) end
local ON = process.args[3]
local function place(id, banner)
	local sv = M.server({jobId = "edit", placeId = id, quiet = "."})
	local SSS, SG = sv.service("ServerScriptService"), sv.service("StarterGui")
	local setup = M.new("Script", "LeagueSetup", SSS, {Source = M.read(ON .. "/LeagueSetup.luau"), Enabled = true})
	M.new("ModuleScript", "ScheduledGames", setup, {Source = M.read("../scheduled-games/ScheduledGames.luau")})
	local GD = M.new("Folder", "GameDirector", SSS)
	M.new("Script", "Main", GD, {Source = M.read(ON .. "/Main.luau"), Enabled = true})
	M.new("ModuleScript", "TeamManager", GD, {Source = M.read(process.args[1] .. "/ServerScriptService/GameDirector/TeamManager.luau")})
	M.new("LocalScript", "Client", M.new("ScreenGui", "LeagueSetupUI", SG), {Source = M.read(ON .. "/Client.luau"), Enabled = true})
	sv.exec(M.new("Script", "install", nil, {Source = read("install.lua")}))
	return sv, SSS, SG
end
local sv, SSS, SG = place(5)
eq(#sv.errors, 0, "installer " .. tostring(sv.errors[1]))
yes(SSS.LeagueSetup.Source == read("LeagueSetup.luau") and SSS.LeagueSetup.ScheduledGames.Source == read("ScheduledGames.luau") and SSS.GameDirector.Main.Source == read("Main.luau") and SSS.GameDirector.TeamManager.Source == read("TeamManager.luau") and SG.LeagueSetupUI.Client.Source == read("Client.luau"), "installed source differs")
sv.exec(M.new("Script", "install", nil, {Source = read("install.lua")})) eq(#sv.errors, 0, "twice")
SSS.LeagueSetup.Source = read("LeagueSetup.luau"):gsub("[^\n]*the league's own pair[^\n]*\n", "") -- a copy that has v2
sv.exec(M.new("Script", "install", nil, {Source = read("install.lua")})) yes(#sv.errors == 0 and SSS.LeagueSetup.Source == read("LeagueSetup.luau"), "update from v2")
local live, s2 = place(81668714713302) yes(#live.errors == 1 and s2.LeagueSetup.Source == M.read(ON .. "/LeagueSetup.luau"), "the live place")
print("ok   installer (the error above is wanted)")
