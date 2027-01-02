-- The arena's real LeagueSetup, LeagueClipboard, TeamManager and Main, with a stand-in league server (docs/ARENA-API.md).
local process = require("@lune/process")
local A = require("../../game-saves/test/arena")
local M = A.M
local fs = require("@lune/fs")
local function built(name) local path = process.args[2] .. "/" .. name .. ".luau" return fs.isFile(path) and M.read(path) or nil end -- (../jerseys changes these two)
local MAIN, TEAMS = built("Main"), built("TeamManager")
local SETUP, MODULE, LINK, REPORT = M.read(process.args[2] .. "/LeagueSetup.luau"), built("ScheduledGames") or M.read("ScheduledGames.luau"), M.read("../facility/roblox/VenueLink.luau"), M.read("../facility/roblox/ArenaReport.server.luau")
local PLACE = 81668714713302
local function eq(got, want, what) if got ~= want then error(string.format("%s: got %s, wanted %s", what, tostring(got), tostring(want)), 2) end end
local function yes(v, what) if not v then error(what, 2) end end

-- ===== the league server =====
local L
local W = {}
local function P(id, name, rank, alts) return {id = tostring(id), name = name, rank = rank, alts = alts or {}} end
local function league(tip) -- two games at the same time
	L = {down = false, seen = {}, beats = {}, over = {}, offer = {}, minutes = 60, server = {g1 = "guid-g1", g2 = "guid-g2"}, games = {
		g1 = {at = tip, home = {code = "PHI", name = "Philadelphia Phantoms", names = {"philadelphia phantoms"}, people = {P(100, "PhiOwner", 1, {"190"}), P(105, "HomeBench", 2), P(101, "HomeTip", 4), P(102, "HomeLeft", 4), P(103, "HomeRight", 4), P(104, "HomeGK", 4)}},
			away = {code = "EDM", name = "Edmonton Elders", names = {"edmonton elders"}, people = {P(200, "EdmOwner", 1), P(201, "AwayTip", 4), P(202, "AwayLeft", 4), P(203, "AwayRight", 4), P(204, "AwayGK", 4), P(205, "AwayBench", 4)}}},
		g2 = {at = tip, home = {code = "TOR", name = "Toronto Wizards", names = {"toronto wizards"}, people = {P(300, "TorOwner", 1), P(301, "TorOne", 4)}},
			away = {code = "DC", name = "D.C. Owls", names = {"d.c. owls"}, people = {P(400, "DcOwner", 1)}}},
	}}
end
local function epoch() return (M.epoch + M.now) * 1000 end
local function copy(t) return M.raw.decode(M.raw.encode(t)) end
local function one(id)
	local g = copy(L.games[id])
	g.id, g.week, g.status, g.over, g.move = id, 3, L.games[id].status or "scheduled", L.over[id] == true, L.offer[id]
	g.opensAt = g.at - 3600000
	return {now = epoch(), season = {number = 1, name = "Season 1", test = false, label = "Season 1"}, delays = {5, 10, 15, 30}, game = g}
end
local function answer(path, b)
	if L.down then return nil end
	if L.code then return L.code, L.text and {error = "x", message = L.text} or {} end
	table.insert(L.seen, {path = path, body = b})
	local function no(code, text) return code, {error = "x", message = text} end
	if path == "/v1/venues/beat" then table.insert(L.beats, b) return 200, {ok = true} end
	if path == "/v1/arena/games" then return 200, {now = epoch(), season = {name = "Season 1"}, games = {one("g1").game, one("g2").game}} end
	if path == "/v1/arena/claim" then
		for id, s in L.server do if s == b.psid then return 200, one(id) end end
		return no(404, "This server wasn't made for a scheduled game.")
	end
	if not L.games[b.gameId] then return no(404, "That game isn't on the schedule.") end
	if path == "/v1/arena/game" then return 200, one(b.gameId) end
	if path == "/v1/arena/enter" then
		if epoch() < L.games[b.gameId].at - 3600000 and not b.staff then return no(409, "That game's arena opens in 2 hours.") end
		return 200, {gameId = b.gameId, serverId = L.server[b.gameId]}
	end
	if path == "/v1/arena/time" then
		local g, m = L.games[b.gameId], L.offer[b.gameId]
		local side = b.user == g.home.people[1].id and "home" or b.user == g.away.people[1].id and "away"
		if not side and not b.staff then return no(403, "Only the two teams' owners and coaches, or league staff, can change the time.") end
		local text
		if b.action == "delay" or b.action == "postpone" then
			local at = b.minutes and math.max(g.at, epoch()) + b.minutes * 60000
			if side then L.offer[b.gameId] = {id = "7", by = g[side].code, to = "", at = at, postpone = b.action == "postpone"} text = "Asked the other team"
			elseif at then g.at = at text = "The game is delayed" else g.status = "postponed" text = "The game is postponed." end
		elseif b.action == "accept" then
			if m.by == (side and g[side].code) then return no(403, "That offer isn't yours to answer.") end
			if m.at then g.at = m.at else g.status = "postponed" end
			L.offer[b.gameId] = nil text = "Game moved"
		else L.offer[b.gameId] = nil text = "Gone" end
		local r = one(b.gameId)
		r.ok, r.message = true, text
		return 200, r
	end
	error("no such route " .. path)
end

-- ===== the arena =====
local function server(id, psid, opts)
	opts = opts or {}
	opts.jobId, opts.psid, opts.placeId, opts.plain, opts.league = id, psid, PLACE, true, answer
	opts.build = function(sv, setup, module)
		setup._p.Source = SETUP
		if TEAMS then sv.service("ServerScriptService").GameDirector.TeamManager._p.Source = TEAMS end
		if MAIN then sv.service("ServerScriptService").GameDirector.Main._p.Source = MAIN end
		module("ScheduledGames", setup, MODULE)
		local report = M.new("Script", "ArenaReport", sv.service("ServerScriptService"), {Source = REPORT})
		module("VenueLink", report, LINK)
		M.as(sv, function() M.wait(0.1) sv.exec(report) end)
	end
	local sv = A.server(opts)
	sv.ref = sv.join("RefOne", 900, "Refs")
	sv.p = {}
	return sv
end
local PEOPLE = {HomeTip = 101, HomeLeft = 102, HomeRight = 103, HomeGK = 104, HomeBench = 105, AwayTip = 201, AwayLeft = 202, AwayRight = 203, AwayGK = 204, AwayBench = 205, PhiOwner = 100, EdmOwner = 200}
local function join(sv, ...) for _, n in {...} do sv.p[n] = sv.join(n, PEOPLE[n], "Fans") end M.run(4) end
local function everyone(sv) join(sv, "HomeTip", "HomeLeft", "HomeRight", "HomeGK", "AwayTip", "AwayLeft", "AwayRight", "AwayGK", "PhiOwner", "EdmOwner") end
local function team(sv, n) return sv.p[n].Team.Name end
local function at(sv, k) return sv.setup:GetAttribute(k) end
local function ok(r, what) assert(r and r.ok, what .. ": " .. tostring(r and r.err)) return r end
local function lineup(sv, side, boss) for _, x in {{"tip", "Tip"}, {"left", "Left"}, {"right", "Right"}, {"gk", "GK"}} do ok(sv.ask(sv.clip, sv.p[boss], "setSlot", x[1], PEOPLE[side .. x[2]]), "slot") end end
local function load(sv, id) return ok(sv.ask(sv.setup, sv.ref, "schedLoad", id or "g1"), "load") end
local function notice(p) local n = p:GetAttribute("ScheduleNotice") return n and M.raw.decode(n).text or "" end

function W.L() return L end
W.A, W.PEOPLE, W.PLACE, W.league, W.epoch, W.server, W.join, W.everyone, W.team, W.at, W.ok, W.lineup, W.load, W.notice, W.eq, W.yes = A, PEOPLE, PLACE, league, epoch, server, join, everyone, team, at, ok, lineup, load, notice, eq, yes
return W
