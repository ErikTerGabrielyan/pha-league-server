-- lune run test/run.luau (from arena-door): the real door script on pretend servers, with a stand-in league server
local M = require("../../game-saves/test/roblox")
local DOOR, LINK = M.read("LeagueDoor.server.luau"), M.read("../facility/roblox/VenueLink.luau")
local bad = 0
local function check(what, got, want) if got ~= want then bad += 1 end print((got == want and "  ok   " or "  BAD  ") .. what .. (got == want and "" or ": got " .. tostring(got))) end
local function person(id, alts) return {id = tostring(id), name = "p" .. id, rank = 4, alts = alts or {}} end
local L
local function fresh()
	L = {down = false, calls = 0, g1 = {id = "g1", home = {people = {person(101, {"190"})}}, away = {people = {person(201), {name = "NoId", rank = 4, alts = {}}}}}, g2 = {id = "g2", home = {people = {person(301)}}, away = {people = {person(401)}}}}
end
local function league(path, b)
	L.calls += 1
	if L.down then return nil end
	if L.broken and path == "/v1/arena/game" and b.gameId == L.broken then return 500, {error = "x"} end
	if path == "/v1/arena/games" then return 200, {games = {{id = "g1"}, {id = "g2"}}} end
	if path == "/v1/arena/game" then return 200, {game = L[b.gameId]} end
	if b.psid == "guid-g1" then return 200, {game = L.g1} end
	return 404, {error = "no_game", message = "no"}
end
local function server(psid, edit)
	local sv = M.server({jobId = "door", psid = psid, league = league})
	M.as(sv, function()
		M.new("Team", "Fans", sv.service("Teams"))
		local report = M.new("Folder", "ArenaReport", sv.service("ServerScriptService"))
		M.new("ModuleScript", "VenueLink", report, {Source = LINK})
		local src = DOOR
		if edit ~= "as shipped" then
			local n
			src, n = src:gsub("local ON = false", "local ON = true") assert(n == 1)
			src, n = src:gsub("local INVITED = {}", "local INVITED = {[777] = true}") assert(n == 1)
		end
		sv.exec(M.new("Script", "LeagueDoor", sv.service("ServerScriptService"), {Source = src}))
	end)
	return sv
end
local function arrive(sv, id, rank, props)
	props = props or {}
	props.Rank = rank
	local p = sv.join("p" .. id, id, "Fans", props)
	M.run(20)
	local out = p._p.Kicked
	return out == nil, out
end
fresh()
print("as shipped (off)")
local sv = server("", "as shipped") check("nobody is sent away", arrive(sv, 999, 0), true) check("and nothing is asked", L.calls, 0)
print("a scheduled game's own server")
sv = server("guid-g1")
check("home player, plain member", arrive(sv, 101, 1), true) check("away player, not in the group", arrive(sv, 201, 0), true) check("linked alt", arrive(sv, 190, 1), true)
check("team owner rank", arrive(sv, 555, 10), true) check("invited guest", arrive(sv, 777, 0), true)
check("a player of another game", arrive(sv, 301, 1), false) check("a stranger", arrive(sv, 999, 1), false)
check("a stranger who says they came for this game", arrive(sv, 998, 1, {JoinData = {TeleportData = {fblGame = "g1"}}}), false)
table.insert(L.g1.home.people, person(150)) M.run(30) check("signed a moment ago", arrive(sv, 150, 1), true)
print("the normal arena")
sv = server("")
check("player of game 1", arrive(sv, 101, 1), true) check("player of game 2", arrive(sv, 401, 1), true) check("a stranger", arrive(sv, 999, 1), false)
sv = server("vip") check("a private server of something else: a stranger", arrive(sv, 999, 1), false) check("... a player", arrive(sv, 301, 1), true)
print("the league server is down")
L.down = true sv = server("guid-g1")
local inside, text = arrive(sv, 101, 1) check("only the old rank rule: plain member", inside, false) check("told to try again", text ~= nil and text:find("try again in a minute") ~= nil, true)
check("staff", arrive(sv, 556, 250), true) check("invited guest", arrive(sv, 777, 0), true)
L.down = false M.run(15) check("back up: the player gets in", arrive(sv, 101, 1), true)
L.broken = "g2" sv = server("") check("one list fails: the other still counts", arrive(sv, 101, 1), true)
inside, text = arrive(sv, 999, 1) check("... and a stranger stays out", inside, false)
print("Roblox doesn't say the rank")
L.broken = nil sv = server("guid-g1")
check("player", arrive(sv, 101, 0, {NoRank = true}), true) check("stranger", arrive(sv, 999, 0, {NoRank = true}), false)
for _, e in sv.errors do check("script error " .. tostring(e), false, true) end
print(bad == 0 and "all good" or bad .. " bad") if bad > 0 then require("@lune/process").exit(1) end
