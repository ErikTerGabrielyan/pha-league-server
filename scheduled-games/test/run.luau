-- lune run test/run.luau <arena source folder> <build output> [only tests whose name has this]
local process = require("@lune/process")
local W = require("./world")
local A, PLACE, PEOPLE = W.A, W.PLACE, W.PEOPLE
local M, L = A.M, nil
local league, epoch, server, join, everyone, team, at, ok, lineup, load, notice, eq, yes = W.league, W.epoch, W.server, W.join, W.everyone, W.team, W.at, W.ok, W.lineup, W.load, W.notice, W.eq, W.yes
local ONLY = process.args[3]
local passed, failed = 0, {}

local function test(name, minutes, fn) -- minutes until game time when the test starts
	if ONLY and not name:find(ONLY, 1, true) then return end
	M.errors = {}
	league(epoch() + minutes * 60000)
	L = W.L()
	local from, t0 = #M.servers + 1, os.clock()
	local good, err = xpcall(fn, function(e) return tostring(e) .. "\n" .. debug.traceback() end)
	for i = from, #M.servers do
		local sv = M.servers[i]
		if good and #sv.errors > 0 then good, err = false, "script error: " .. sv.errors[1] end
		if good and not sv.opts.expectWarn then for _, l in sv.lines do if l:find("^WARN") then good, err = false, "unexpected warning: " .. l break end end end
		sv.dead = true
	end
	print(string.format("%s %s (%.1fs)", good and "ok  " or "FAIL", name, os.clock() - t0))
	if good then passed += 1 else table.insert(failed, name) print(err) end
end

test("one tap loads teams, uniforms, season, owners and players", 30, function()
	local sv = server("a")
	everyone(sv)
	local stranger = sv.join("Stranger", 999, "Home")
	eq(team(sv, "HomeTip"), "Fans", "nobody moves before a game is loaded")
	eq(#ok(sv.ask(sv.setup, sv.ref, "schedList"), "list").games, 2, "games")
	load(sv)
	eq(at(sv, "HomeTeam"), "Philadelphia", "home") eq(at(sv, "AwayTeam"), "Edmonton", "Elders = Eiders")
	yes(at(sv, "HomeKit") >= 1, "uniform") eq(at(sv, "Season"), "Season 1", "season")
	yes(at(sv, "Seasons"):find("Season 1", 1, true) and at(sv, "Seasons"):find("Test Season", 1, true), "in the season list")
	for n, side in {HomeTip = "Home", HomeGK = "Home", PhiOwner = "Home", AwayTip = "Away", EdmOwner = "Away"} do eq(team(sv, n), side, n) end
	eq(stranger.Team.Name, "Fans", "not on either roster") eq(sv.ref.Team.Name, "Refs", "the ref stays")
	eq(at(sv, "HomeManager"), 100, "home manager") eq(at(sv, "AwayManager"), 200, "away manager")
	eq(at(sv, "ScheduleGameId"), "g1", "ID") eq(at(sv, "ScheduleHomeHere"), "5/6", "here")
	join(sv, "HomeBench", "AwayBench")
	eq(team(sv, "HomeBench"), "Home", "auto team on join") eq(team(sv, "AwayBench"), "Away", "auto team on join")
	eq(at(sv, "HomeManager"), 100, "the owner keeps it")
	eq(sv.p.PhiOwner:GetAttribute("ScheduleSide"), "Home", "buttons for the owner") eq(sv.p.HomeTip:GetAttribute("ScheduleSide"), nil, "not for a player")
	M.run(25)
	local b = L.beats[#L.beats]
	eq(b.game.scheduleId, "g1", "the report has the ID") eq(b.game.reserved, nil, "a normal arena")
end)

test("the coach fills in for the owner, a player only close to game time, and the owner takes over", 30, function()
	local sv = server("a")
	load(sv)
	join(sv, "HomeTip", "AwayTip")
	eq(at(sv, "HomeManager"), 0, "no player this early")
	join(sv, "HomeBench")
	eq(at(sv, "HomeManager"), 105, "the head coach")
	M.run(26 * 60)
	eq(at(sv, "AwayManager"), 201, "a player stands in")
	join(sv, "PhiOwner", "EdmOwner")
	eq(at(sv, "HomeManager"), 100, "owner") eq(at(sv, "AwayManager"), 200, "owner")
	sv.leave(sv.p.PhiOwner) M.run(3)
	eq(at(sv, "HomeManager"), 105, "back to the coach")
	sv.p.Alt = sv.join("OwnerAlt", 190, "Fans") M.run(4)
	eq(at(sv, "HomeManager"), 190, "the owner's linked alt counts")
end)

test("changes by hand stick", 30, function()
	local sv = server("a")
	load(sv) everyone(sv)
	ok(sv.ask(sv.setup, sv.ref, "move", 101, "Fans"), "move")
	ok(sv.ask(sv.setup, sv.ref, "setManager", "Home", 102), "manager")
	local sub = sv.join("SubGuy", 950, "Fans")
	M.run(4)
	ok(sv.ask(sv.setup, sv.ref, "move", 950, "Home"), "sub")
	ok(sv.ask(sv.setup, sv.ref, "setSeason", "Test Season"), "season")
	M.run(50)
	eq(team(sv, "HomeTip"), "Fans", "stays a fan") eq(at(sv, "HomeManager"), 102, "manager") eq(sub.Team.Name, "Home", "the sub stays") eq(at(sv, "Season"), "Test Season", "season")
	sv.leave(sub) M.run(3) sub = sv.join("SubGuy", 950, "Fans") M.run(4)
	eq(sub.Team.Name, "Home", "and is back after dropping out")
	sv.leave(sv.p.HomeLeft) M.run(3)
	eq(at(sv, "HomeManager"), 100, "the picked manager left: the owner again")
	-- a trade while everybody waits
	table.remove(L.games.g1.home.people, 5) -- HomeRight
	M.run(25)
	eq(team(sv, "HomeRight"), "Fans", "traded away")
	yes(sv.ask(sv.setup, sv.p.HomeGK, "schedLoad", "g2").err, "a player can't load")
	ok(sv.ask(sv.setup, sv.ref, "schedUnload"), "unload")
	eq(at(sv, "ScheduleGameId"), "", "unloaded") eq(team(sv, "HomeGK"), "Home", "teams stay")
	join(sv, "HomeBench") eq(team(sv, "HomeBench"), "Fans", "by hand again")
end)

test("two games at the same time, each in its own server", 20, function()
	local lobby = server("lobby")
	local a, b = server("a", "guid-g1"), server("b", "guid-g2")
	M.run(5)
	eq(at(a, "HomeTeam"), "Philadelphia", "server A") eq(at(b, "HomeTeam"), "Toronto", "server B") eq(at(b, "AwayTeam"), "DC", "D.C. Owls") eq(at(lobby, "ScheduleGameId"), "", "the normal arena has none")
	local p1 = lobby.join("HomeTip", 101, "Fans", {JoinData = {TeleportData = {fblGame = "g1"}}})
	local p2 = lobby.join("TorOwner", 300, "Fans", {JoinData = {TeleportData = {fblGame = "g2"}}})
	local p3 = lobby.join("Watcher", 777, "Fans", {JoinData = {TeleportData = {fblGame = "g1"}}})
	lobby.join("Visitor", 778, "Fans")
	lobby.join("Faker", 779, "Fans", {JoinData = {TeleportData = {fblGame = {"x"}}}})
	M.run(2)
	local to = {}
	for _, t in lobby.trips do to[t.name] = t.to eq(t.place, PLACE, "place") end
	eq(to.HomeTip, "guid-g1", "trip") eq(to.Watcher, "guid-g1", "same server") eq(to.TorOwner, "guid-g2", "the other one") eq(#lobby.trips, 3, "only those three")
	everyone(a)
	b.p.TorOwner = b.join("TorOwner", 300, "Fans") b.p.HomeTip = b.join("HomeTip", 101, "Fans") M.run(4)
	eq(at(b, "HomeManager"), 300, "owner in B") eq(team(b, "HomeTip"), "Fans", "a player of the other game only watches") eq(team(a, "HomeTip"), "Home", "and plays in A")
	lineup(a, "Home", "PhiOwner") lineup(a, "Away", "EdmOwner")
	M.run(20 * 60)
	yes(a.D.state ~= "WaitingForPlayers", "A started: " .. a.D.state) eq(at(b, "LeagueState"), "setup", "B waits for its lineups")
	local seen = {}
	for _, x in L.beats do if x.game and x.game.reserved then seen[x.job] = x.game.scheduleId end end
	eq(seen.a, "g1", "report A") eq(seen.b, "g2", "report B")
end)

test("the game starts by itself at game time with both lineups in, and the whole game runs", 10, function()
	local sv = server("a", "guid-g1")
	M.run(3) everyone(sv)
	lineup(sv, "Home", "PhiOwner")
	M.run(11 * 60)
	eq(at(sv, "LeagueState"), "setup", "one lineup is missing")
	lineup(sv, "Away", "EdmOwner")
	M.run(8) eq(at(sv, "LeagueState"), "setup", "a moment to change your mind")
	A.to(sv, "Live", 120)
	join(sv, "AwayBench") M.run(3)
	eq(team(sv, "AwayBench"), "Away", "late player") yes(sv.p.AwayBench:GetAttribute("LeagueBench"), "goes to the bench")
	sv.leave(sv.p.EdmOwner) M.run(2)
	eq(at(sv, "ScheduleGameId"), "g1", "still that game")
	A.goal(sv, "HomeTip", 9) A.to(sv, "Live", 60)
	M.as(sv, function() sv.D.period = 2 sv.D.remaining = 2 end)
	A.to(sv, "PostGame", 90)
	eq(sv.results[1].season, "Season 1", "filed under Season 1")
	L.over.g1 = true
	A.to(sv, "WaitingForPlayers", 120) M.run(30)
	eq(at(sv, "ScheduleGameId"), "", "unloaded") eq(sv.TM.count("Home"), 0, "nobody is put back on a team")
	yes(sv.ask(sv.setup, sv.ref, "schedLoad", "g1").err:find("already been played", 1, true), "can't be loaded again")
end)

test("a cancelled start waits for a person, and it can be turned off", 1, function()
	local sv = server("a")
	load(sv) everyone(sv) lineup(sv, "Home", "PhiOwner") lineup(sv, "Away", "EdmOwner")
	M.run(70, function() return at(sv, "LeagueState") == "countdown" end)
	eq(at(sv, "LeagueState"), "countdown", "started")
	ok(sv.ask(sv.setup, sv.ref, "startGame"), "cancel")
	M.run(60)
	eq(at(sv, "LeagueState"), "setup", "stays cancelled") eq(at(sv, "ScheduleAuto"), false, "off")
	ok(sv.ask(sv.setup, sv.ref, "schedAuto", true), "on again")
	yes(M.run(30, function() return at(sv, "LeagueState") == "countdown" end), "starts")
end)

test("owners ask for a delay, the other one accepts, and the game waits", 2, function()
	local sv = server("a")
	load(sv) everyone(sv) lineup(sv, "Home", "PhiOwner") lineup(sv, "Away", "EdmOwner")
	local tip = at(sv, "ScheduleAt")
	yes(sv.ask(sv.setup, sv.p.HomeTip, "schedTime", {action = "delay", minutes = 5}).err, "not a player")
	ok(sv.ask(sv.setup, sv.p.PhiOwner, "schedTime", {action = "delay", minutes = 5}), "ask")
	local m = M.raw.decode(at(sv, "ScheduleMove"))
	eq(m.by, "Home", "by") eq(math.round(m.at - tip), 300, "to")
	M.run(3 * 60) eq(at(sv, "LeagueState"), "setup", "doesn't start while a request is open")
	ok(sv.ask(sv.setup, sv.p.EdmOwner, "schedTime", {action = "accept", offerId = m.id}), "accept")
	eq(at(sv, "ScheduleMove"), "", "answered") eq(math.round(at(sv, "ScheduleAt") - tip), 300, "new time")
	M.run(60) eq(at(sv, "LeagueState"), "setup", "waits for the new time")
	yes(M.run(200, function() return at(sv, "LeagueState") == "countdown" end), "then starts")
end)

test("postponed by staff, and a change made in the hub shows up here", 30, function()
	local sv = server("a")
	load(sv) everyone(sv)
	L.games.g1.at += 600000
	M.run(25) eq(at(sv, "ScheduleAt"), L.games.g1.at / 1000, "moved in the hub")
	local boss = sv.join("StaffOne", 950, "Fans", {Rank = 12}) M.run(1)
	ok(sv.ask(sv.setup, boss, "schedTime", {action = "postpone"}), "postpone")
	eq(at(sv, "ScheduleStatus"), "postponed", "status")
end)

test("the league server is down: everything still works by hand, and a game's server keeps trying", 20, function()
	L.down = true
	local sv, own = server("a"), server("b", "guid-g1")
	yes(sv.ask(sv.setup, sv.ref, "schedList").offline, "says so")
	local p = sv.join("HomeTip", 101, "Fans", {JoinData = {TeleportData = {fblGame = "g1"}}}) M.run(1)
	yes(notice(p):find("can't be reached", 1, true), "told: " .. notice(p)) eq(#sv.trips, 0, "stays here")
	ok(sv.ask(sv.setup, sv.ref, "move", 101, "Home"), "move")
	ok(sv.ask(sv.setup, sv.ref, "setTeams", {Home = {key = "Philadelphia", kit = 1}, Away = {key = "Northern", kit = 1}}), "teams")
	L.down = false
	M.run(40) eq(at(own, "ScheduleGameId"), "g1", "loaded once it's back") eq(at(sv, "ScheduleGameId"), "", "only there")
end)

test("no key, a wrong key, a broken or silent league server: a clear message, and a whole setup by hand", 20, function()
	local function by(sv, words, what)
		local r = sv.ask(sv.setup, sv.ref, "schedList")
		yes(not r.ok and r.offline and r.err:find(words, 1, true) and r.err:find("other tabs", 1, true), what .. ": " .. tostring(r.err))
		yes(#r.err <= 190, "fits on the tab: " .. r.err)
		local l = sv.ask(sv.setup, sv.ref, "schedLoad", "g1")
		yes(not l.ok and l.err:find(words, 1, true), "LOAD: " .. tostring(l.err))
	end
	local sv, studio, own = server("a", nil, {noKey = true, expectWarn = true}), server("s", nil, {studio = true}), server("b", "guid-g1", {noKey = true, expectWarn = true})
	by(sv, "no key", "no key") by(studio, "Studio isn't connected", "Studio")
	eq(#L.seen, 0, "nothing was sent")
	local p = sv.join("HomeTip", 101, "Fans", {JoinData = {TeleportData = {fblGame = "g1"}}}) M.run(1)
	yes(notice(p):find("can't be reached", 1, true) and not notice(p):find("key", 1, true), "players get the short version: " .. notice(p))
	local t = server("c")
	L.code, L.text = 401, "Missing or wrong X-FBL-Game-Key." by(t, "didn't accept", "wrong key")
	L.code, L.text = 500, "Something went wrong" by(t, "(500)", "error")
	L.code, L.text = 502, nil by(t, "(502)", "restarting")
	L.code, L.text = 200, nil by(t, "can't read", "an empty answer")
	L.code = nil L.down = true by(t, "didn't answer", "silent") L.down = false
	M.run(11) yes(t.ask(t.setup, t.ref, "schedList").ok, "works again by itself")
	-- without a key a whole game can be set up and started by hand, also in a game's own server
	for _, x in {sv, own} do
		ok(x.ask(x.setup, x.ref, "setTeams", {Home = {key = "Philadelphia", kit = 1}, Away = {key = "Northern", kit = 1}}), "teams")
		if x == sv then x.p.HomeTip = p join(x, "HomeLeft", "HomeRight", "HomeGK", "AwayTip", "AwayLeft", "AwayRight", "AwayGK") else join(x, "HomeTip", "HomeLeft", "HomeRight", "HomeGK", "AwayTip", "AwayLeft", "AwayRight", "AwayGK") end
		for n in x.p do ok(x.ask(x.setup, x.ref, "move", PEOPLE[n], n:sub(1, 4)), "move") end
		for _, side in {"Home", "Away"} do ok(x.ask(x.setup, x.ref, "setManager", side, PEOPLE[side .. "Tip"]), "manager") M.run(1) lineup(x, side, side .. "Tip") end
		M.run(1)
		ok(x.ask(x.setup, x.ref, "startGame", true), "start") M.run(2) eq(at(x, "LeagueState"), "countdown", "started by hand")
	end
end)

test("too early, a failed trip, and staff", 180, function()
	local fails = 0
	local sv = server("a", nil, {expectWarn = true, teleport = function(sv, p) if p.Name == "Unlucky" then fails += 1 error("HTTP 500", 0) end end})
	local go = {JoinData = {TeleportData = {fblGame = "g1"}}}
	local p = sv.join("HomeTip", 101, "Fans", go) M.run(1)
	yes(notice(p):find("opens in 2 hours", 1, true), notice(p)) eq(#sv.trips, 0, "stays")
	go.Rank = 12 sv.join("StaffOne", 950, "Fans", go) M.run(1) eq(#sv.trips, 1, "staff go in")
	local u = sv.join("Unlucky", 951, "Fans", go) M.run(20)
	eq(fails, 4, "tries") yes(notice(u):find("couldn't take you", 1, true), notice(u))
	local full = sv.join("Flooded", 952, "Fans", go) M.run(1)
	M.as(sv, function() sv.service("TeleportService").TeleportInitFailed:Fire(full, "Flooded", "x") end)
	M.run(10) eq(#sv.trips, 2, "waits") M.run(10) eq(#sv.trips, 3, "then goes again")
end)

test("a server that closed loads its game again, and a scrimmage is left alone", 20, function()
	local a = server("a", "guid-g1") M.run(3) everyone(a) a.crash()
	local b = server("b", "guid-g1") M.run(3) everyone(b)
	eq(at(b, "HomeManager"), 100, "owner again") eq(team(b, "AwayGK"), "Away", "teams again")
	local other = server("c", "somebody-elses") M.run(5) eq(at(other, "ScheduleGameId"), "", "not a game's server")
	M.as(b, function() b.setup:SetAttribute("Scrimmage", true) end)
	join(b, "HomeBench") eq(team(b, "HomeBench"), "Fans", "no auto team in a scrimmage")
end)

print(string.format("%d passed, %d failed%s", passed, #failed, #failed > 0 and (": " .. table.concat(failed, "; ")) or ""))
process.exit(#failed == 0 and 0 or 1)
