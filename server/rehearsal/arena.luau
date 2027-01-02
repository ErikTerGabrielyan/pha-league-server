-- The arena's real scripts (run by the scheduled-games tests) talking to the rehearsal's real league server over HTTP.
-- cd scheduled-games; lune run ../server/rehearsal/arena.luau <arena> <build output> <url> <json: games and people>
local process, net, serde = require("@lune/process"), require("@lune/net"), require("@lune/serde")
local W = require("../../scheduled-games/test/world")
local A, M, at, eq, yes, ok = W.A, W.A.M, W.at, W.eq, W.yes, W.ok
local URL, S = process.args[3], serde.decode("json", process.args[4])
M.epoch = S.start / 1000 - M.now
W.league(0)
local calls, queue = {}, {}
local function send(path, body)
	local r = net.request({url = URL .. path, method = "POST", headers = {["content-type"] = "application/json", ["x-sim-time"] = tostring(math.floor(W.epoch()))}, body = serde.encode("json", body or {})})
	calls[path] = (calls[path] or 0) + 1
	return r.statusCode, serde.decode("json", r.body)
end
-- A script in the arena waits for its answer. The web call itself is made in between, outside the pretend servers' clock.
local function real(path, body)
	local q = {path = path, body = body}
	table.insert(queue, q)
	while not q.code do M.wait(0.05) end
	return q.code, q.answer
end
local run = M.run
function M.run(seconds, until_)
	local stop = M.now + seconds
	while true do
		local done = false
		run(stop - M.now, function() done = until_ ~= nil and until_() or false return done or #queue > 0 end)
		if #queue == 0 then return done end
		local batch = queue
		queue = {}
		for _, q in batch do local code, answer = send(q.path, q.body) q.answer = answer q.code = code end
		if done then return true end
	end
end
local function server(id, psid, o) return W.server(id, psid, setmetatable(o or {}, {__newindex = function(t, k, v) rawset(t, k, k == "league" and real or v) end})) end
local function step(t) print("\n--- " .. t) end
local function good(t) print("  ok   " .. t) end
local function seat(sv, side, t) -- the owner plays too: four spots, three drafted players
	for i, slot in {"tip", "left", "right", "gk"} do ok(sv.ask(sv.clip, sv.p[t.people[1].name], "setSlot", slot, t.people[i].id), side .. " " .. slot) end
end

step("Players press Join in the normal arena")
local lobby = server("lobby")
M.run(5)
for _, g in S.games do for _, t in {g.home, g.away} do for _, x in t.people do lobby.join(x.name, x.id, "Fans", {JoinData = {TeleportData = {fblGame = g.id}}}) end end end
M.run(6)
local to = {}
for _, t in lobby.trips do to[t.name] = t.to end
for _, g in S.games do
	g.server = to[g.home.people[1].name]
	yes(g.server and #g.server == 36, "no server for " .. g.id .. ": " .. tostring(g.server))
	for _, t in {g.home, g.away} do for _, x in t.people do eq(to[x.name], g.server, x.name .. " is sent to") end end
end
yes(S.games[1].server ~= S.games[2].server, "both games got one server")
good("8 people of each game are sent to that game's own server: " .. S.games[1].server .. " and " .. S.games[2].server)

step("Both servers start and load their own game")
for i, g in S.games do
	local sv = server("job-" .. i, g.server) g.sv = sv
	M.run(4)
	eq(at(sv, "ScheduleGameId"), g.id, "loaded game") eq(at(sv, "Season"), "Season 1", "season")
	print("  " .. at(sv, "HomeTeam") .. " (home, uniform " .. at(sv, "HomeKit") .. ") vs " .. at(sv, "AwayTeam") .. " (away, uniform " .. at(sv, "AwayKit") .. ")")
	for _, t in {g.home, g.away} do for _, x in t.people do sv.p[x.name] = sv.join(x.name, x.id, "Fans") end end
	sv.p.Watcher = sv.join("Watcher", 777, "Fans")
	M.run(5)
	for side, t in {Home = g.home, Away = g.away} do for _, x in t.people do eq(W.team(sv, x.name), side, x.name .. " is on") end eq(at(sv, side .. "Manager"), t.people[1].id, side .. " manager") end
	eq(W.team(sv, "Watcher"), "Fans", "somebody on no roster")
	good("everyone is on the right side, the owners run their teams, a stranger only watches")
end

step("Lineups in, tip-off by itself at 8:00")
for _, g in S.games do seat(g.sv, "Home", g.home) seat(g.sv, "Away", g.away) end
local a, b = S.games[1].sv, S.games[2].sv
M.run(60) eq(at(a, "LeagueState"), "setup", "waits for game time")
yes(M.run(25 * 60, function() return at(a, "LeagueState") == "countdown" end), "game 1 never started")
print("  game 1 counts down at " .. os.date("!%H:%M:%S UTC", W.epoch() / 1000)) yes(math.abs(W.epoch() - S.tip) < 90000, "not at game time")
yes(at(b, "LeagueState") == "countdown" or M.run(30, function() return at(b, "LeagueState") == "countdown" end), "game 2 never started")
good("both start at game time")

step("They play, and the scores go out")
for i, g in S.games do
	local sv = g.sv
	A.to(sv, "Live", 180)
	A.goal(sv, g.home.people[1].name, 8 + i) A.to(sv, "Live", 90) -- a clear lead: a close game waits for the last attack, and nobody here can shoot
	A.goal(sv, g.away.people[1].name, 2) A.to(sv, "Live", 90)
	M.as(sv, function() sv.D.period = 2 sv.D.remaining = 2 end)
	A.to(sv, "PostGame", 120)
	local r = sv.results[1]
	yes(r, "no result") eq(r.season, "Season 1", "filed under")
	local code, answer = send("/v1/results", r)
	yes(code == 200 and answer.saved, "the league server didn't save it: " .. serde.encode("json", answer))
	print(string.format("  FINAL %s %d, %s %d", r.home.name, r.home.score, r.away.name, r.away.score)) good("saved by the league server")
end
M.run(60)
for _, g in S.games do for _, e in g.sv.errors do error("script error: " .. e) end eq(at(g.sv, "ScheduleGameId"), "", "unloaded after the game") end
good("both servers put the game away")
for _, sv in {lobby, a, b} do for _, l in sv.lines do if l:find("^WARN") then print("  " .. l) end end end
print("\ncalls to the league server: " .. serde.encode("json", calls))
